// Rendering of user-authored message text (study comments, chat, feed posts):
// sanitize to plain text, then decorate with our own trusted URL / scripture /
// @mention anchors, plus link and scripture previews.
//
// Lives apart from models/Utils.js because it pulls in scripture-guide,
// DOMPurify and the Narration scripture panel. Utils is imported by the app
// shell, so while this sat there every visitor downloaded all of it in the
// entry chunk; only the study / chat / feed views that render messages need it
// (ClickUp 14ymvzx7y60).
import React, { useState, useEffect } from "react";
import Parser from "html-react-parser";
import DOMPurify from "dompurify";
import { detectReferences, lookupReference, generateReference } from "scripture-guide";
import BoMOnlineAPI, { assetUrl } from "src/models/BoMOnlineAPI";
import { getCache, setCache } from "./Cache";
import { determineLanguage, md5hash } from "./Utils";
import { Spinner } from "../views/_Common/Loader";
import { ScripturePanelSingle } from "../views/Page/Narration";
import { makeScriptureLinkReplacer } from "../views/_Common/scriptureLinkReplacer";
import { ScriptureRefGrid } from "../views/_Common/ScriptureRefGrid";
import { useAppController } from "src/contexts/AppControllerContext";

export function formatText(message, setPanel, appController, isSection) {
  if (message.length === 0) return false;
  if (message.mentionedUsers.length > 0) {
    // Sanitize the untrusted message body to plain text before injecting the
    // trusted @mention anchors below (this branch renders via Parser directly,
    // bypassing ParseMessage's sanitize, so it needs its own defense).
    let newText = sanitizeUserText(message.message);
    message.mentionedUsers.forEach((mentionUser) => {
      newText = newText.replaceAll(
        "@" + mentionUser.nickname,
        `<a className="tagUser" id=${mentionUser.userId} nickName=${mentionUser.nickname}>${mentionUser.nickname}</a>`,
      );
    });

    return Parser(newText, {
      replace: (domNode) => {
        if (domNode.attribs && domNode.attribs.classname === "tagUser") {
          return (
            <a
              className={domNode.attribs.classname}
              onClick={() => {
                if (isSection) {
                  appController.functions.openGroupList(
                    !appController.states.studyGroup.isGroupListOpen,
                  );
                  appController.functions.openDrawer({
                    key: "message",
                    val: domNode.attribs.id,
                  });
                } else {
                  setPanel({ key: "message", val: domNode.attribs.id });
                }
              }}
            >
              {domNode.children[0].data}
            </a>
          );
        }
      },
    });
  } else {
    return ParseMessage(message.message);
  }
}

export function ParseMessage(string,appController) {
  const [{ html, urls, scriptures }] = useState(replaceURLWithHTMLLinks(string,appController));
  const [activeRef, setActiveRef] = useState(null);
  if (typeof string !== "string") return string;
  // Active-ref selection layered on the shared replacer: index lookup drives
  // both the " active" class and the click-to-select behavior.
  const options = {
    replace: makeScriptureLinkReplacer({
      onClick: (ref) => setActiveRef(scriptures.indexOf(ref)),
      getClassName: (ref) =>
        "scripture_link" +
        (activeRef === scriptures.indexOf(ref) ? " active" : ""),
    }),
  };

  return (
    <>
      {Parser(html, options)}
      <ScripturesContainer scriptures={scriptures} setActiveRef={setActiveRef} activeRef={activeRef} />
      <LinkPreviewContainer urls={urls} />
    </>
  );
}

function ScripturesContainer({ scriptures, setActiveRef, activeRef }) {
  if(!scriptures?.length) return null;
  //normalize references
  const lang = determineLanguage();
  scriptures = scriptures.map(scripture => lookupReference(scripture, lang).verse_ids).map(verse_ids => generateReference(verse_ids, lang));
  scriptures = [...new Set(scriptures)];
  return <div className="scriptureContainerWrapper">
    {scriptures.length > 1 && (
      <ScriptureRefGrid
        items={scriptures}
        activeIndex={activeRef}
        onSelect={setActiveRef}
      />
    )}
    <ScripturePanelSingle scriptureData={{ref:scriptures[activeRef]}}/>
  </div>
}

function LinkPreviewContainer({ urls }) {
  if (!urls) return null;

  return urls.map((url) => <LinkPreview key={url} url={url} />);
}


function CommentaryPreview({url}){
  const appController = useAppController();
  const commentaryId = url.split("/").pop();
  const [commentary, setCommentary] = useState(null);
  const [error,setError] = useState(null);
  useEffect(() => {
    if(!commentaryId) return;
    BoMOnlineAPI({commentary:commentaryId}).then(data => {
      setCommentary(data.commentary);
    }).catch(err => {
      setError(err?.message || JSON.stringify(err));
    });
  }, []);
  if(!commentary) return error ? <code>{commentaryId} | {error}</code> : <Spinner />;

  const source_id = commentaryId.toString().slice(-5).slice(0,3);
  const { title, publication, text:html } = commentary[commentaryId] || {};
  const { source_title, source_name } = publication || {};
  const text = Parser(html);

  const popUpCommentary = () => {
    appController.functions.setPopUp({
      type: "commentary",
      underSlug: window.location.href.replace(/^.*?\/\/.*?\//, ""),
      ids: [commentaryId.toString()],
      popUpData: commentary});
  };


  return <div className="commentaryPreview" onClick={popUpCommentary}>
    <img src={`${assetUrl}/source/cover/${source_id}`} alt={source_title || source_name || ""} />
    <div className="commentaryPreviewContent">
      <div className="commentaryPreviewContentTitle">{title}</div>
      <div className="commentaryPreviewContentText">{text}</div>
      <div className="commentaryPreviewContentSource">{source_name}: {source_title}</div>
    </div>
  </div>
}


function LinkPreview({ url }) {
  const fetcher = async (url) => {
    const apikey = "1ac77035736dd239dee7958f10930622"; // public linkpreview.net client key, moved verbatim from Utils.js (in history since Init) // pragma: allowlist secret
    const hash = "link." + md5hash(url);
    const cached = await getCache({ [hash]: true });
    const found = cached.found;
    const key = Object.keys(found).shift();
    if (cached.found[key]) return cached.found[key];

    const response = await fetch("https://api.linkpreview.net", {
      method: "POST",
      body: `key=${apikey}&q=${url}`,
    });
    const json = await response.json();
    if (!json?.title) return null;
    const returnObj = [];
    returnObj[hash] = {
      title: json.title,
      description: json.description,
      image: json.image,
      hostname: json.url.split("/")[2].replace(/^www\./, ""),
      url: json.url,
    };

    setCache(returnObj);
    return returnObj[hash];
  };
  const [linkData, setLinkData] = useState(null);
  const [hasImage, setHasImage] = useState(true);
  useEffect(() => {
    fetcher(url).then((data) => setLinkData(data));
  }, []);

  //check if commentary. TODO: Check domain
  if(/commentary\/\d+$/.test(url)) return <CommentaryPreview url={url} />



  if (!linkData) return null;
  if (!linkData.title) return null;

  return (
    <a
      href={linkData.url}
      target="_blank"
      className="linkPreviewA"
      rel="noreferrer"
    >
      <div className="linkPreview">
        {linkData.image && hasImage && (
          <div className="linkPreviewImg">
            <img onError={() => setHasImage(false)} src={linkData.image} alt={linkData.title || ""} />
          </div>
        )}
        <div className="linkPreviewText">
          <h3>{linkData.title}</h3>
          <p>{linkData.description}</p>
          <div>
            <span>{linkData.siteName}</span>
            <span>{linkData.siteName && linkData.hostname && " • "}</span>
            <span>{linkData.hostname}</span>
          </div>
        </div>
      </div>
    </a>
  );
}

// Defense-in-depth: user comment/message text is untrusted and must NEVER be
// able to inject executable markup, regardless of which component renders it or
// whether html-react-parser's incidental neutralization changes in a future
// version/refactor. Comments support NO user-authored HTML formatting — the only
// markup ParseMessage emits is the URL / scripture / @mention anchors WE generate
// downstream. So the tightest correct treatment is to strip ALL tags from the
// raw text first (DOMPurify `ALLOWED_TAGS: []`), leaving only the text content,
// then decorate it with our own trusted anchors. This neutralizes <script>,
// <img onerror=…>, javascript: URLs, event-handler attributes, etc. at the
// render trust boundary while preserving legitimate scripture links / URLs.
export function sanitizeUserText(text) {
  if (typeof text !== "string") return text;
  return DOMPurify.sanitize(text, {
    ALLOWED_TAGS: [],
    ALLOWED_ATTR: [],
    // strip the element AND its contents for dangerous tags so e.g.
    // "<script>alert(1)</script>" leaves nothing behind, not the inner text.
    FORBID_CONTENTS: ["script", "style"],
    KEEP_CONTENT: true,
  });
}

function replaceURLWithHTMLLinks(text) {
  if (typeof text.replace !== "function") return text;
  // Sanitize the untrusted input to plain text BEFORE we inject our own trusted
  // anchor markup (URL / scripture links), so user-supplied markup can never be
  // parsed into live DOM by html-react-parser below.
  text = sanitizeUserText(text);
  const exp = /(\b(https?|ftp|file):\/\/[-A-Z0-9+&@#\/%?=~_|!:,.;$]*[-A-Z0-9+&@#\/%=~_|])/gi;
  let html = text.replace(
    exp,
    (match) => urlHTML(match),
  );
  const urls = text.match(exp) || [];

  const lang = determineLanguage();

  let scriptures = [];
  html = detectReferences(html, (scripture) => {
    if (!scripture) return;
    scriptures.push(scripture);
    return `<a className="scripture_link">${scripture}</a>`
  }, { language: lang, chainAcrossMarkers: false },
  );
  //dedupe
  scriptures = [...new Set(scriptures)];

  return { html, urls, scriptures }



}


function urlHTML(url,force) {
  const isCommentary = /commentary\/\d+$/.test(url);
  if(isCommentary && !force) return "";
  return `<a target='_blank' href='${url}'>${friendlyUrl(url)}</a>`;
}


function friendlyUrl(url) {
  url = url.replace(/^.*?\/\//, "");
  url = url.replace(/^www./, "");
  url = decodeURI(url);
  url = start_and_end(url);
  return url;
}

function start_and_end(str) {
  if (str.length > 60) {
    return str.substr(0, 50) + "..." + str.substr(str.length - 10, str.length);
  }
  return str;
}
