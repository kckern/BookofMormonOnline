import { createContext, useContext, useLayoutEffect, useMemo, useState, useEffect, useRef } from "react";
import { uuid4 } from "src/models/MessengerController";
import { Link, useLocation } from "react-router-dom";
import { useLegacyParams } from "src/models/routeParams";

import { Card, CardHeader, CardBody, Button } from "reactstrap";



import {
  FaxInFeed,
  ImageInFeed,
  SectionInFeed,
  TextInFeed,
  CommentaryInFeed,
} from "src/views/_Common/Study/StudyInFeed";

import "./StudyGroupFeed.css";
import "./Home.css";
import "./Home.m.css";

import faceload from "src/views/_Common/svg/loadbar.svg";
import { breakCache, timeAgoString, tokenImage, determineLanguage } from "src/models/Utils";

import { label } from "src/models/Utils";
import { ParseMessage } from "src/models/messageRendering";
import labelOr from "./tiles/_ds/labelOr";
import BoMOnlineAPI from "src/models/BoMOnlineAPI.js";
import autosizeTextareas from "src/views/_Common/autosizeTextareas";
import { analytics, GOALS } from "../../models/analytics/index.js";
import { prepareQuery } from "../_Common/Study/StudyChat.js";
import like from "../_Common/Study/svg/like.svg";
import comment from "../_Common/Study/svg/comment.svg";
import SweetAlert from "react-bootstrap-sweetalert";
import useModalA11y from "../_Common/AppModal/useModalA11y";


import soloIcon from "src/views/_Common/Study/svg/solo.svg";
import privateIcon from "src/views/_Common/Study/svg/private.svg";
import publicIcon from "src/views/_Common/Study/svg/public.svg";
import openIcon from "src/views/_Common/Study/svg/open.svg";
import ReactTooltip from "react-tooltip";
import trophy from "src/views/User/svg/trophy.svg";
import { GroupCallToAction, GroupLeaderBoard, communityHref, groupImgFallback } from "./Community.js";
import { md5 } from "../../models/Utils.js";
import { useAppController } from "src/contexts/AppControllerContext";
import { useMessenger } from "src/contexts/MessengerContext";
import { useFeedAccess } from "./feedAccess";
import { useStudySend, SendError } from "../_Common/Study/useStudySend";
import { MAX_MESSAGE_LENGTH } from "src/models/Utils";
import { scrollToFeedTarget } from "./feedTarget";

export async function loadLinkedContent(items) {
  const groups = new Map();
  for (const item of items || []) {
    const language = item?.link?.lang || determineLanguage();
    if (!groups.has(language)) groups.set(language, []);
    groups.get(language).push(item);
  }
  const hydrated = {};
  await Promise.all([...groups.entries()].map(async ([language, messages]) => {
    const query = prepareQuery(messages);
    if (!Object.keys(query).length) return;
    const result = await BoMOnlineAPI(query, { useCache: false, lang: language });
    for (const [type, values] of Object.entries(result || {})) {
      if (!hydrated[type]) hydrated[type] = {};
      for (const [key, value] of Object.entries(values || {})) {
        hydrated[type][`${language}:${key}`] = value;
      }
    }
  }));
  return hydrated;
}

const ReplyDrafts = createContext(null);

export function HomeFeed(props) {
  const access = useFeedAccess(props.unlistedBeta);
  const groups = useAppController().states.studyGroup?.groupList;
  const drafts = useMemo(() => new Map(), [access.session, props.activeGroup, props.messageId, props.unlistedBeta]);
  useLayoutEffect(() => {
    for (const [key, draft] of drafts) {
      if (draft.privateGroup && !groups?.some(group =>
        group.url === draft.privateGroup && group.myMemberState === "joined"
      )) drafts.delete(key);
    }
  }, [drafts, groups, access.key]);
  return <ReplyDrafts.Provider value={drafts}>
    <FeedContent key={JSON.stringify([access.key, props.activeGroup, props.messageId])} {...props} readable={access.readable} />
  </ReplyDrafts.Provider>;
}

function FeedContent({
  readable,
  activeGroup,
  messageId,
  setActiveGroup,
  unlistedBeta = false,
}) {
  const appController = useAppController();
  const messenger = useMessenger();
  const [homeItems, setHomeItems] = useState([]);
  const [homeGroups, setHomeGroups] = useState([]);
  const [loader, setLoader] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [linkedContent, setLinkedContent] = useState({});
  // Incremental reveal: build the DOM a page at a time instead of mounting all
  // ~200+ feed cards up-front. Each card still lazy-loads its own comments via
  // VisibilitySensor; this just caps how many cards exist at once.
  const FEED_PAGE_SIZE = 20;
  const [visibleCount, setVisibleCount] = useState(FEED_PAGE_SIZE);

  useEffect(() => {
    const removeDeleted = (event) => {
      const { channelUrl, messageId: deletedId } = event.detail || {};
      setHomeItems((items) => items.filter((item) => item.id !== deletedId || item.channel_url !== channelUrl));
    };
    window.addEventListener("messengerMessageDeleted", removeDeleted);
    return () => window.removeEventListener("messengerMessageDeleted", removeDeleted);
  }, []);

  useEffect(() => {
    if (!unlistedBeta) return undefined;
    const urls = homeGroups.map((group) => group.url).filter(Boolean);
    urls.forEach((url) => messenger.subscribePublicChannel?.(url));
    return () => urls.forEach((url) => messenger.unsubscribePublicChannel?.(url));
  }, [homeGroups, messenger, unlistedBeta]);

  useEffect(() => {
    // Guard against setState after unmount / stale activeGroup change: an
    // async effect body can't return a cleanup, so run the work in an inner
    // fn and short-circuit every setState once `cancelled` flips.
    let cancelled = false;
    let detachAutosize = () => {};

    const load = async () => {
      let token = appController.states.user.token;
      setLoader(null);
      setLoaded(false);
      setLoadFailed(false);
      let r = await BoMOnlineAPI(
        { homefeed: { token, channel: activeGroup, message: messageId, unlisted: unlistedBeta } },
        { useCache: false },
      );
      if (cancelled) return;
      const page = r?.homefeed?.[0];
      if (!page || typeof page !== "object" || Array.isArray(page)) throw new Error("Feed unavailable");
      // The API's stripEmptyDeep omits empty arrays, including a new group's feed.
      const groups = (page.groups ?? []).filter(readable);
      const allowed = new Set(groups.map(group => group.url));
      const items = (page.feed ?? []).filter(item => allowed.has(item.channel_url));
      let linkedContent = await loadLinkedContent(items);
      if (cancelled) return;
      setLinkedContent(linkedContent);
      setHomeItems(items);
      setHomeGroups(groups);
      setVisibleCount(FEED_PAGE_SIZE);
      setLoader(null);
      setLoaded(true);

      detachAutosize = autosizeTextareas(document.getElementsByTagName("textarea"));
    };

    load().catch(() => {
      if (cancelled) return;
      messenger?.reportStudy?.("feed_error");
      setLoadFailed(true);
    });

    return () => {
      cancelled = true;
      detachAutosize();
    };
  }, [activeGroup, messageId, unlistedBeta, attempt]);

  // D4: a deep-linked message lands at the top of the feed panel, not below
  // the fold. Re-run briefly while banner/card images settle, but stop the
  // moment the reader scrolls on their own.
  useEffect(() => {
    if (!messageId || !homeItems.length) return undefined;
    let userMoved = false;
    const stop = () => { userMoved = true; };
    const evts = ["wheel", "touchstart", "keydown", "pointerdown"];
    evts.forEach((e) => window.addEventListener(e, stop, { passive: true, once: true }));
    const go = () => { if (!userMoved) scrollToFeedTarget(document, messageId); };
    const raf = requestAnimationFrame(go);
    const timers = [400, 1200, 2500].map((ms) => setTimeout(go, ms));
    return () => {
      cancelAnimationFrame(raf);
      timers.forEach(clearTimeout);
      evts.forEach((e) => window.removeEventListener(e, stop));
    };
  }, [homeItems, messageId]);

  if (loader) return loader;
  if (loadFailed) return (
    <div className="homeFeedEmpty" role="alert">
      {labelOr("feed_load_failed", "Couldn’t load discussions.")}{" "}
      <button type="button" onClick={() => setAttempt(n => n + 1)}>{labelOr("retry", "Retry")}</button>
    </div>
  );
  let bannerGroup = activeGroup
    ? homeGroups?.filter((g) => g.url === activeGroup).shift()
    : null;
  const hasMore = visibleCount < homeItems.length;
  const revealMore = () =>
    setVisibleCount((c) => Math.min(c + FEED_PAGE_SIZE, homeItems.length));
  let items = homeItems.slice(0, visibleCount).map((item, seq) => (
    <HomeFeedItem
      seq={seq}
      item={item}
      homeGroups={homeGroups}
      setActiveGroup={setActiveGroup}
      linkedContent={linkedContent}
      key={item.id}
    />
  ));
  return (
    <>
      <HomeFeedBanner
        bannerGroup={bannerGroup}
        setActiveGroup={setActiveGroup}
      />
      <ReactTooltip
        id="privacyTip"
        place="right"
        effect="solid"
        className="privacyTip"
        backgroundColor={"#FFF"}
        arrowColor={"#FFF"}
        html
      />
      <ReactTooltip
        id="likeTip"
        place="top"
        effect="solid"
        className="likeTip"
        backgroundColor={"#666"}
        arrowColor={"#666"}
        color={"#000"}
        html
      />
      {!loaded && <div className="homeFeedLoading"><img src={faceload} alt="" className="feedLoadMoreSpinner" /></div>}
      {loaded && !homeItems.length && (
        <div className="homeFeedEmpty" role="status">
          {labelOr("feed_no_posts", "No discussions to show yet.")}
        </div>
      )}
      {items}
      {hasMore && <FeedLoadMore key={visibleCount} onReveal={revealMore} />}
    </>
  );
}

// Reveals the next page when the sentinel scrolls near the viewport. Uses a
// native IntersectionObserver (with a generous rootMargin) so it works no
// matter which ancestor (.rightPanelScroll, window, etc.) actually scrolls —
// react-visibility-sensor misses custom scroll containers here.
function FeedLoadMore({ onReveal }) {
  const ref = useRef(null);
  useEffect(() => {
    const node = ref.current;
    if (!node || typeof IntersectionObserver === "undefined") {
      // Fallback: no IO support → reveal immediately so content isn't stuck.
      onReveal();
      return undefined;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) onReveal();
      },
      { rootMargin: "600px" },
    );
    io.observe(node);
    return () => io.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div ref={ref} className="feedLoadMoreSentinel" aria-hidden="true">
      {/* Inline spinner only — NOT <Loader />, whose .loadBar is position:absolute
          top:20vh (a page-level overlay). Inside this sentinel that collapsed the
          div to 0px and pinned the spinner floating over the feed the whole time
          hasMore was true. A plain inline <img> flows normally, gives the sentinel
          real height (a solid IntersectionObserver target), and scrolls away with
          the feed once the next page reveals. */}
      <img src={faceload} alt="" className="feedLoadMoreSpinner" />
    </div>
  );
}

function HomeFeedBanner({ bannerGroup, setActiveGroup }) {
  useEffect(() => {
    ReactTooltip.rebuild();
  }, []);

  if (!bannerGroup) return null;
  return (
    <Card className="homeBannerCard">
      <CardBody className="homeBanner">
        <div className="homeBannerImg">
          <img src={bannerGroup.picture} alt={bannerGroup.name || ""} onError={groupImgFallback} />
          <GroupCallToAction
            groupData={bannerGroup}
          />
        </div>
        <div className="homeBannerText">
          <h3>
            {bannerGroup.name}
            <Link to={communityHref()} onClick={() => setActiveGroup(null)}>
              ×
            </Link>
          </h3>
          <div className="description">{bannerGroup.description}</div>
        </div>
      </CardBody>
      <CardBody>
        <GroupLeaderBoard groupData={bannerGroup} />
      </CardBody>
    </Card>
  );
}

function HomeFeedItem({
  seq,
  item,
  homeGroups,
  linkedContent,
  setActiveGroup,
}) {
  const appController = useAppController();
  const messenger = useMessenger();
  const typeIcons = {
    public: publicIcon,
    private: privateIcon,
    solo: soloIcon,
    open: openIcon,
  };

  const myGroups =
    appController.states.studyGroup?.groupList.map((g) => g.url) || [];
  const [comments, fetchComments] = useState([]);
  const [fetching, setFetching] = useState(false);
  const [publicChannel, setPublicChannel] = useState(null);
  // Track mount so the post-await setState in loadCommentsFromAPI can't fire
  // after the feed item scrolls out / the feed reloads (unmounted-setState warn).
  const isMounted = useRef(true);
  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
    };
  }, []);

  //load comments from api immediate if seq==1
  useEffect(() => {
    if (seq === 0) {
      loadCommentsFromAPI();
    }
  }, [seq]);

  const iAmInGroup = myGroups.includes(item.channel_url);

  const memberChannel = iAmInGroup
    ? appController.states.studyGroup?.groupList
        .filter((g) => g.url === item.channel_url)
        .shift()
    : null;

  let group =
    homeGroups?.filter((g) => g.url === item.channel_url).shift() || {};
  const outsiderMayReply = group.membership_policy === "fixed" && group.reply_policy === "authenticated";
  useEffect(() => {
    let cancelled = false;
    if (!iAmInGroup && outsiderMayReply && appController.states.user.user) {
      messenger.sb?.groupChannel?.getChannel(item.channel_url)
        .then((channel) => { if (!cancelled) setPublicChannel(channel); })
        .catch(() => { if (!cancelled) setPublicChannel(null); });
    } else {
      setPublicChannel(null);
    }
    return () => { cancelled = true; };
  }, [appController.states.user.user, iAmInGroup, item.channel_url, messenger, outsiderMayReply]);
  const sbChannel = memberChannel || publicChannel;
  let timeAgo = timeAgoString(item.timestamp / 1000);

  let privacyIcon = typeIcons[group.privacy];

  let memberMap = {};
  for (let i in group.members) {
    let m = group.members[i];
    memberMap[m.user_id] = m;
  }
  
  const loadCommentsFromAPI = async () => {
    if(fetching) return;
    setFetching(true);
    let message = item.id;
    let channel = item.channel_url;
    let token = appController.states.user.token;
    try {
      const result = await BoMOnlineAPI({ homethread: { token, channel, message } }, { useCache: false });
      if (isMounted.current) fetchComments(result?.homethread || []);
    } catch {
      return;
    } finally {
      if (isMounted.current) setFetching(false);
    }
  }
  

  const handleVisibilityChange = async (visible) => {
    if (visible && !comments?.length && item.replycount) {
      loadCommentsFromAPI();
    }
  };

  // Was <VisibilitySensor>, which resolves its child through
  // ReactDOM.findDOMNode — removed in React 19, so this threw and took the
  // WHOLE community feed down (/home/community rendered nothing).
  // IntersectionObserver does the same job natively: no dependency, no
  // findDOMNode, and no extra wrapper element to disturb the feed layout.
  const cardRef = useRef(null);
  useEffect(() => {
    const el = cardRef.current;
    if (!el) return undefined;
    if (typeof IntersectionObserver === "undefined") {
      // jsdom and very old browsers: load rather than never load.
      handleVisibilityChange(true);
      return undefined;
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) handleVisibilityChange(true);
      },
      { threshold: 0 },
    );
    io.observe(el);
    return () => io.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [comments?.length, item.replycount]);

  // Live replies (backlog #12): the controller dispatches
  // addMessageToThread<parentId> for every socket-delivered thread reply, so
  // other users' comments appear in place instead of waiting for a
  // visibility-triggered refetch. Comments dedupes by id downstream, so the
  // sender's own optimistic copy never doubles. Ref mirror keeps the handler
  // reading current state without re-binding the listener every render.
  const liveReplyCtx = useRef({});
  liveReplyCtx.current = { comments, loadCommentsFromAPI, replycount: item.replycount };
  useEffect(() => {
    const eventName = "addMessageToThread" + item.id;
    const onLiveReply = (e) => {
      const msg = e.message;
      if (msg?.channelUrl !== item.channel_url || !isMounted.current) return;
      const ctx = liveReplyCtx.current;
      // Thread never loaded but has history: pull the whole thread (the new
      // reply is already persisted server-side) so older replies aren't
      // orphaned behind the live one.
      if (!ctx.comments?.length && ctx.replycount) return ctx.loadCommentsFromAPI();
      let progress = 0;
      try {
        const summary = msg._sender?.metaData?.summary;
        const parsed = typeof summary === "string" ? JSON.parse(summary) : summary;
        progress = parsed?.completed || 0;
      } catch (err) {}
      const shaped = {
        timestamp: msg.createdAt,
        msg: msg.message,
        id: msg.messageId,
        channel_url: msg.channelUrl,
        user: {
          picture: msg._sender?.plainProfileUrl,
          nickname: msg._sender?.nickname,
          user_id: msg._sender?.userId,
          progress,
          isBot: !!msg._sender?.metaData?.isBot,
        },
      };
      fetchComments((prev) => (Array.isArray(prev) ? [...prev, shaped] : [shaped]));
    };
    window.addEventListener(eventName, onLiveReply, false);
    const removeDeletedReply = (event) => {
      if (event.detail?.channelUrl !== item.channel_url) return;
      fetchComments((current) => current.filter((comment) => comment.id !== event.detail?.messageId));
    };
    window.addEventListener("messengerMessageDeleted", removeDeletedReply, false);
    return () => {
      window.removeEventListener(eventName, onLiveReply, false);
      window.removeEventListener("messengerMessageDeleted", removeDeletedReply, false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id]);
  let finished = item.user.finished;
  const trophyImg = finished ? (
    <img className="trophy" src={trophy} alt={label("finished")} />
  ) : null;
  const statusBox = item.user.isBot ?
  <div className="progress bot">{label("bot")}</div> :
  <div className="progress">{item.user.progress}%</div>;
  return (
    <>
      <Card className="homeFeed" innerRef={cardRef} key={item.id} data-feed-id={item.id}>
        <CardHeader className="homeFeedHeader group noselect" key={item.id}>
          <div className="topLine" key={item.id}>
            <Link
              to={communityHref(group.url)}
              data-tip={`${label(group.privacy + "_group")}`}
              data-class={`privacyTip_${group.privacy}`}
              data-for={"privacyTip"}
              data-arrow-color={""}
              className={"groupName " + group.privacy}
            >
              <img src={privacyIcon} alt={label(group.privacy + "_group") || ""} />{" "}
              {group.name}
            </Link>
          </div>

          <div className="timestamp">
            <Link to={communityHref(group.url, item.id)}>{timeAgo}</Link>
          </div>
        </CardHeader>
        <CardHeader className="homeFeedHeader noselect">
          <Link className="imagebox" to={`/home/profile/${item.user.user_id}`}>
            {trophyImg}
            <img
              src={item.user.picture}
              onError={breakCache}
              alt={item.user.nickname || ""}
            />
            {statusBox}
          </Link>
          <h5>
            <div>
              <Link to={`/home/profile/${item.user.user_id}`}>{item.user.nickname}</Link>
              <span className="feedAction">
                {label("honorific", -1) + label("honorific_subject", -1) + " "}
                {label(determinAction(item))}
              </span>
            </div>
          </h5>

          <Link className="groupAvatarLink" to={communityHref(group.url)}>
            <img
              className="groupAvatar"
              src={group.picture}
              alt={group.name || group.url || ""}
            />
          </Link>
        </CardHeader>
        <CardBody className="homeFeedBody">
          {item.msg === "•" ? null : (
            <div className="itemMsg"><MessageMedia item={item} /> {ParseMessage(item.msg || "")}</div>
          )}
        
          <ContentInFeed
            item={item}
            linkedContent={linkedContent}
          />
        </CardBody>
        <Comments
					loadCommentsFromAPI={loadCommentsFromAPI}
          fetchComments={fetchComments}
          comments={comments}
          item={item}
          group={group}
          sbChannel={sbChannel}
          count={item.replycount}
          memberMap={memberMap}
        />
      </Card>
    </>
  );
}

function determinAction(item) {
  let noMsg = item.msg === "•";
  const key = item?.link?.key;

  if (key) return noMsg ? `highlighted_${key}` : `commented_${key}`;

  return "posted_comment";
}

function ContentInFeed({ item, linkedContent }) {
  if (!linkedContent || !item) return null;
  const link = item?.link;
  // No attachment on this post → render nothing.
  if (!link || !link.key) return null;
  let map = {
    text: "textInFeed",
    section: "sectionInFeed",
    fax: "faxInFeed",
    com: "commentaryInFeed",
    img: "imageInFeed",
  };
  let key = map[link.key];
  if (!key) return null;
  let val = link.val;
  const language = link.lang || determineLanguage();
  let content = linkedContent?.[key]?.[`${language}:${val}`] ?? linkedContent?.[key]?.[val];
  // Never render an attachment container that isn't hydrated — an unresolved
  // link must show nothing, not an empty scripture/commentary card. (fax resolves
  // its content from textInFeed inside the switch, so exempt it from this guard.)
  if (key !== "faxInFeed" && (!content || Object.keys(content).length === 0)) return null;

  switch (key) {
    case "textInFeed":
      return (
        <TextInFeed
          textData={content}
          highlights={item.highlights}
        />
      );
    case "sectionInFeed":
      return (
        <SectionInFeed
          sectionData={content}
          highlights={[]}
        />
      );
    case "commentaryInFeed":
      return (
        <CommentaryInFeed
          comData={content}
          highlights={item.highlights}
        />
      );
    case "imageInFeed":
      return <ImageInFeed imageData={content} />;
    case "faxInFeed":
      let pieces = val.split(".");
      let version = pieces.pop();
      val = pieces.shift();
      content = linkedContent?.textInFeed?.[val] || {};
      return (
        <FaxInFeed
          textData={content}
          item={item}
          version={version}
        />
      );
    default:
      return null;
  }
}

function LikeUI({ likes, memberMap }) {
  likes = likes || [];
  let likecutoff = 2;
  let likeObjs = likes.map((l) => memberMap[l]).filter((x) => !!x);
  let likecount = likes.length;
  let namedlikes = likeObjs.slice(0, likecutoff) || [];
  let otherlikes = likeObjs.slice(likecutoff) || [];
  let otherstring = otherlikes.length
    ? label("and_x_others", [otherlikes.length])
    : null;
  let likelabel =
    likecount === 1 ? label("like_this_singular") : label("like_this_plural");
  if (likes.length === 0)
    return (
      <>
        <img src={like} className="like" alt="" /> 0 {label("likes")}
      </>
    );

  let html = `<ul>${likeObjs
    .map(
      (i) =>
        `<li><img src='${i?.picture}' alt=''><span class='progress'>${i?.progress}%</span> ${i?.nickname}</li>`,
    )
    .join("")}</ul>`;

  return (
    <span data-tip={html} data-for={"likeTip"}>
      <img src={like} className="like" alt="" />
      <b>
        {namedlikes
          ?.map((u) => u?.nickname)
          .join(
            otherstring
              ? label("honorific", -1) + ", "
              : label("honorific", -1) + " " + label("and") + " ",
          ) +
          label("honorific", -1) +
          label("honorific_subject", -1) +
          " "}
      </b>{" "}
      {otherstring} {likelabel}
    </span>
  );
}


function MessageMedia({ item }) {

  return null;

  const [componendId] = useState(md5(item.id));
  const [parentElementWidth, setParentElementWidth] = useState(0);
  const [mediaSize, setMediaSize] = useState(null);

  const imageUrl = "https://ipxy.io/img/WVhKMGFXTnNaVWxrUFVNXlJFdyVkSEIyWjNZMkpuVl5iRDFvZEhSd2NeVV5OVE5CSlRJMU1rWWxNalVeUm5OamIyNTBaVzUwTFdOa1p6UXRNITVqWkc1KmJuTjBZV2ReWVcwdVkyOXRKVEkxTWtaMkpUSTFNa1owTlRFdU1qZzROUzAlTlNVXk5USkdOREU1TWprNU9ESTJYelk1T0RrJU5ETTRPVEUlTlRRME9EUmZOek0xTVRrek9UVTROVEU1TVRjMk1qVTVYMjR1YW5CbkpUSTFNMFp6ZEhBbE1qVXpSR1J6ZEMxcWNHZGZaVEUxSlRJMU1qWmZibU5mYUhRbE1qVXpSSE5qYjI1MFpXNTBMV05rWnpRdE0hNWpaRzUqYm5OMFlXZF5ZVzB1WTI5dEpUSTFNalpmYm1OZlkyRjBKVEkxTTBRJU1EQWxNalVeTmw5dVkxOXZhR01sTWpVelJGQmFVM2h3TlROWmFYTk5RVmd0ZW4qWFpuUWxNalVeTm1Wa2JTVV5OVE5FUVU5Uk1XTXdkMEpCUVVGQkpUSTFNalpqWTJJbE1qVXpSRGN0TlNVXk5USTJiMmdsTWpVelJEQXdYMEZtUVd0dE0wViFZbEJMWmpkRE1WWjFSWGx6T1clIVVFTjRRazR0VTJoTE9IQlpOVmR6V0VFdGJFNUtRMUVsTWpVXk5tOWxKVEkxTTBRMk5VRTBRVFkyUlNVXk5USTJYMjVqWDNOKlpDVV5OVE5FT0dJek5UUTI";

  const url = "https://www.instagram.com/p/C2DL1tpvgv6"



  const popUpImage = () => {
      // PopupCenter removed - could open in new tab instead
      window.open(url, "_blank");
  }


    useEffect(()=>{
      const parentElement = document.getElementById(componendId)?.parentElement;
      setParentElementWidth(parentElement?.offsetWidth);

    },[!!document.getElementById(componendId), window?.innerWidth]);

    useEffect(()=>{

      if(parentElementWidth < 300) setMediaSize("small");
      else if(parentElementWidth < 500) setMediaSize("medium");
      else setMediaSize("large");

    },[parentElementWidth]);

    if(!mediaSize) return null;

  return <div className="messageMedia" onClick={popUpImage}  id={componendId}>
    <img src={imageUrl} alt="" />
    {mediaSize}
    {parentElementWidth}
  </div>

}

function Comments({ comments, count, item, group, memberMap, sbChannel, fetchComments,fetching,loadCommentsFromAPI}) {

  const appController = useAppController();
  const [alertOn, setAlert] = useState(false);
  useModalA11y(alertOn, { onClose: () => setAlert(false), label: label("members_only") });

  const [newMessages, setNewMessages] = useState([]);
  let myUserId = appController.states.user.user;

  const [itemState] = useState(item);
  const [likes, setLikes] = useState(item.likes || []);

  const toggleLike = () => {
    let tmp = [...likes];
    if (tmp?.includes(myUserId)) tmp.splice(tmp.indexOf(myUserId), 1);
    else tmp.unshift(myUserId);

    setLikes(tmp);
  };

  let itemId = item.id;

  let thread = [];
  if (comments === -1) {
    thread = (
      <div className="commentThreadItem">
        <div className="textbox">
          <div className="mesg">{label("loading_comments")}</div>
        </div>
      </div>
    );
  } else {
    comments = Array.isArray(comments) ? comments : [];
    comments = [
      ...comments.filter((m) => m && m.id !== itemId && !/^[\s•]+$/.test(m.msg)),
      ...newMessages.filter(Boolean),
    ];
    //dedupe comments based on id (skip any holes defensively)
    let seen = {};
    comments = comments.filter(function(item) {
      if (!item) return false;
      return seen.hasOwnProperty(item.id) ? false : (seen[item.id] = true);
    });
    thread = comments.map((comment) => (
      <Comment comment={comment} key={comment.id} />
    ));
  }

  //thead is zero but item.replycount is not zero put a button to load more
  if (!thread.length && item.replycount) {
    thread = <div className="commentThreadItem">
      <div className="buttonRow loadComments">
      <Button onClick={loadCommentsFromAPI}>{label(fetching ? "load" : "load_x_comments",[count])}</Button>
      </div>
    </div>
  }


  count = thread.length || item.replycount;

  let comlabel = (count === 1) ? "comment_count_singular" : "comment_count_plural";

  let countRow = <div className="countRow noselect">
    <div className="likeCount"><LikeUI item={itemState} likes={likes} memberMap={memberMap} /></div>
    <div className="commentCount"><img src={comment} className="commentimg" alt="" />{label(comlabel, [count || "..."])} </div>
  </div>;

  if (!likes.length && !count) countRow = null;

  const handleLike = () => {
    let messageId = item.id;
    const params = {};
    params.isInclusive = true;

    toggleLike();
    sbChannel.getMessagesByMessageId(messageId, params, function(
      messages,
      error,
    ) {
      messages.forEach((message) => {
        if (!likes?.includes(myUserId)) {
          sbChannel.addReaction(message, "like", async function(
            reactionEvent,
            error,
          ) {
            message.applyReactionEvent(reactionEvent);
          });
        } else {
          sbChannel.deleteReaction(message, "like", async function(
            reactionEvent,
            error,
          ) {
            message.applyReactionEvent(reactionEvent);
          });
        }
      });
    });
  };

  const handleComment = () => {
    let el = document.getElementById("feedItem" + itemId);
    el.scrollIntoView({
      behavior: "smooth",
      block: "center",
      inline: "nearest",
    });
    el.focus();
  };

  let buttonRow = (
    <div className={"buttonRow " + (!sbChannel ? "disabledrow" : "")}>
      <Button disabled={!sbChannel} onClick={handleLike}>
        <img src={like} className="like" alt="" />{" "}
        {label(likes.includes(myUserId) ? "unlike" : "like")}{" "}
      </Button>
      <Button disabled={!sbChannel} onClick={handleComment}>
        <img src={comment} className="commentimg" alt="" /> {label("comment")}
      </Button>
    </div>
  );
  //likes = null;
  const mycomment =
    !comments !== -1 ? (
      <MyComment
        setNewMessages={setNewMessages}
        sbChannel={sbChannel}
        group={group}
        itemId={itemId}
        trophy={trophy}
      />
    ) : null;

  return (
    <div className="study home" key={itemId}>
      {countRow}
      {buttonRow}
      {thread}
      {mycomment}
      <SweetAlert
        customClass={"sweet-alert-modal"}
        show={alertOn}
        title={label("members_only")}
        onConfirm={() => setAlert(false)}
        //  onCancel={onCancel}
        showConfirm={true}
        showCancel={true}
        btnSize=""
        cancelBtnBsStyle="danger"
        confirmBtnText={label("join")}
        cancelBtnText={label("cancel")}
        confirmBtnCssClass="model-confirm-btn-css-class"
        cancelBtnCssClass="model-cancel-btn-css-class"
      >
        {label("members_only_detail")}
      </SweetAlert>
    </div>
  );
}

function Comment({ comment }) {
  const appController = useAppController();
  const match = { params: useLegacyParams(), url: useLocation().pathname };
  const urlMatch = parseInt(match.params?.messageId || 0) || 0;
  if (!comment) return null;
  let finished = comment.user.finished;
  const isBot = comment.user.nickname === "StudyBuddy" || comment.user.isBot;
  const botBadge = isBot ? <span className="botBadge">{label("bot")}</span> : null;
  const audienceBadge = comment.participant_role === "audience" ? (
    <span className="audienceBadge">{label("audience")}</span>
  ) : null;
  const trophyImg = finished ? (
    <img className="trophy" src={trophy} alt={label("finished")} />
  ) : null;
  let timeAgo = timeAgoString(comment.timestamp / 1000);
  return (
    <div
      className={
        "commentThreadItem " + (urlMatch === comment.id ? "selected" : "")
      }
      key={comment.id}
    >
      <Link className="imagebox noselect" to={`/home/profile/${comment.user.user_id}`}>
        {trophyImg}
        <img
          src={comment.user.picture}
          onError={breakCache}
          alt={comment.user.nickname || ""}
        />
        {!isBot && (
          <div className="progress">{comment.user.progress || 0}%</div>
        )}
      </Link>
      <div className="textbox">
        <div className="namerow noselect">
          <Link to={`/home/profile/${comment.user.user_id}`}>{comment.user.nickname}</Link> {botBadge} {audienceBadge}{" "}
          <span>
            •{" "}
            <Link to={communityHref(comment.channel_url, comment.id)}>
              {timeAgo}
            </Link>
          </span>
        </div>
        <div className="mesg">{ParseMessage(comment.msg,appController)}</div>
      </div>
    </div>
  );
}

function MyComment({
  group,
  itemId,
  setNewMessages,
  sbChannel,
  trophy,
}) {
  const appController = useAppController();
  let tokenImg = tokenImage();

  let img = appController.states.user.social?.profile_url || tokenImg;

  let joinlabel =
    group.privacy === "open" ? "join_group" : "apply_for_membership";
  let finished = appController.states.user.finished;
  let trophyComp = finished ? (
    <img className="trophy" src={trophy} alt={label("finished")} />
  ) : null;
  const myName = appController.states.user.social?.nickname || "";

  const input = useRef(null);
  const { send, pending, error, scope } = useStudySend(sbChannel, itemId);
  const drafts = useContext(ReplyDrafts);
  const saved = drafts.get(scope);
  const [unconfirmed, setUnconfirmed] = useState(!!saved?.clientMessageId);
  const privateGroup = ["private", "solo"].includes(group.privacy) ? sbChannel?.url : null;

  if (!sbChannel)
    return (
      <div className="commentThreadItem commentComposer">
        <div className="imagebox noselect">
          {trophyComp}
          <img src={img} onError={breakCache} alt={myName} />
          <div className="progress">
            {appController.states.user.progress.completed || 0}%
          </div>
        </div>
        <div className="textbox notmember">
          <textarea
            className="form-control textarea join_to_comment"
            disabled
            placeholder={label("join_to_comment")}
          />
          <GroupCallToAction
            groupData={group}
            joinlabel={label(joinlabel)}
          />
        </div>
      </div>
    );

  const sendMessage = async () => {
    const textbox = input.current;
    if (!textbox.value.trim() || pending) return;
    setUnconfirmed(false);
    const prior = drafts.get(scope);
    const clientMessageId = (prior?.text === textbox.value && prior.clientMessageId) || uuid4();
    const attempt = { text: textbox.value, privateGroup, clientMessageId };
    drafts.set(scope, attempt);
    const message = await send({ message: attempt.text, parentMessageId: itemId, mentionedUserIds: [], clientMessageId });
    if (!message || textbox !== input.current) return;
    if (drafts.get(scope) === attempt) drafts.delete(scope);
    textbox.value = "";
    textbox.focus();
    const sender = message.sender || {};
    setNewMessages(previous => [...previous, {
      timestamp: Math.round(message.createdAt),
      msg: message.message,
      id: message.messageId,
      channel_url: sbChannel.url,
      user: {
        picture: sender.plainProfileUrl,
        nickname: sender.nickname,
        user_id: sender.userId,
        progress: sender.metaData?.summary?.completed || 0,
      },
    }]);
    sbChannel.endTyping();
    analytics.goal(GOALS.COMMENT);
  };

  return (
    <div className="commentThreadItem commentComposer">
      <div className="imagebox noselect">
        <img src={img} onError={breakCache} alt={myName} />
        <div className="progress">
          {appController.states.user.progress.completed || 0}%
        </div>
      </div>
      <div className="textbox">
        <SendError error={error || (unconfirmed && "Delivery unconfirmed")} retry={sendMessage} />
        <textarea
          ref={input}
          key={scope}
          defaultValue={saved?.text || ""}
          onChange={event => {
            setUnconfirmed(false);
            const text = event.target.value;
            if (!text) drafts.delete(scope);
            else if (text !== drafts.get(scope)?.text) drafts.set(scope, { text, privateGroup });
          }}
          disabled={pending}
          maxLength={MAX_MESSAGE_LENGTH}
          id={"feedItem" + itemId}
          className={"form-control textarea" + (pending ? " sending" : "")}
          placeholder={label("say_something")}
          onKeyPress={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              sendMessage();
              e.preventDefault();
            }
          }}
        />
      </div>
    </div>
  );
}
