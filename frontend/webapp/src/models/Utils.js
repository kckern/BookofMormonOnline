import md5lib from "js-md5";
import { randomHex } from "./randomHex";
import React, { useState, useEffect } from "react";
import date from "date-and-time";
import axios from "axios";
import Parser from "html-react-parser";
import moment from "moment";
// The ESM locale builds: they register on the same moment instance as the
// `import moment from "moment"` above. moment/locale/* are CommonJS that
// require("../moment"), which bundled a SECOND copy of moment (~40 KB gzip)
// and put ko/fr on that copy, where timeAgoString never saw them.
import "moment/dist/locale/ko";
import "moment/dist/locale/fr";
import BoMOnlineAPI from "src/models/BoMOnlineAPI";
import { setCache } from "./Cache";
import { storeDictionary } from "./labelSeed";
import { generateAvatarUrl } from "src/components/UserAvatar";
// formatText / ParseMessage / sanitizeUserText moved to ./messageRendering
// (they pull scripture-guide, DOMPurify and Narration into the entry chunk).



export function determineLanguage() {
  const isLocalhost = window.location.host.includes("localhost");
  if(isLocalhost) return "en";
  let subdomain = window.location.host.split(".").shift();
  let tld = window.location.host.split(".").pop();
  
  let aliases = {
    ko: ["kr", "kor"],
    fr: ["fra", "fre"],
    de: ["ger", "deu"],
    es: ["spa","lat"],
    hi: ["hin"],
    eo: ["epo"],
    vn: ["vina", "viet", "vie"],
    swe: ["se", "sv", "swe"],
    pt: ["por"],
    jp: ["jpn"],
    tgl: ["phil", "ph"],
    tr: ["tur", "trk"],
    ru: ["rus","рф","xn--p1ai"],
    slv: ["slv","slo","si"],

    //english editions
    rlds: ["coc","rlds"],
    covoc: ["covoc","cc"],
    str: ["street","streetlegal"],
    plain: ["plain","plainenglish"],
    easy: ["easy","easytoread","erb"],
    concise: ["concise","ctb"],

  };
  let index = {};
  Object.keys(aliases).forEach(i => { index[i] = i; Object.keys(aliases[i]).forEach(j => index[aliases[i][j]] = i); });

  // If subdomain is "app", use browser language preferences
  if(subdomain === "app") {
    const browserLang = navigator.language || navigator.languages?.[0] || "en";
    const langCode = browserLang.split("-")[0].toLowerCase(); // Extract language code (e.g., "en" from "en-US")
    return index[langCode] || langCode || "en"; // Map through aliases, fallback to original code, then "en"
  }
  subdomain = index[subdomain] || null;
  tld = index[tld] || null;
  return tld || subdomain || "en";
}

// Single avatar generator — canonical implementation lives in
// components/UserAvatar.js (mirrored by backend/src/messaging/avatarAssets.ts).
// Function declaration (not a const alias) on purpose: UserAvatar.js imports
// md5hash from this module, so a const re-export would be cycle/TDZ-sensitive.
export function genUserAvatar(user_id) {
  return generateAvatarUrl(user_id);
}



export function tokenImage() {
  const token = localStorage.getItem("token");
  return genUserAvatar(token);
}

export function chronoLabel(string) {
  if (!string) return null;
  //split the tailing digits
  let [label_id, num, info] = string.split("|");
  if (!label_id) return null;
  if (info) return label(label_id, [num, info]);
  if (num) return label(label_id, [num]);
}

export function label(key, inserts) {
  if (inserts && !Array.isArray(inserts)) inserts = [inserts];
  if (!inserts) inserts = [];
  if (!global.dictionary) return " ";
  if (!global.dictionary[key] && inserts[0] === -1) return "";
  // A partial (first-paint baseline) dictionary answers missing keys with the
  // pre-load placeholder, not the raw key (see labelSeed.js).
  if (!global.dictionary[key]) return global.dictionaryPartial ? " " : key;
  let parts = global.dictionary[key].split(/\$(\d+)/);
  let results = [];
  for (let x in parts) {
    let part = parts[x];
    let i = parseInt(part);
    if (i && inserts?.[i - 1]) results.push(inserts?.[i - 1]);
    else results.push(part);
  }
  if (results.length === 1) return results.shift();
  results = results.filter((x) => !!x);
  let allstrings = results.every((i) => typeof i === "string" || typeof i === "number");
  if (allstrings) return results.join("");
  return results.filter((x) => !!x);
}

/**
 * Translate with a real fallback. `label()` echoes the key back when the
 * dictionary lacks it, and returns " " before the dictionary loads — both are
 * truthy, so `label(key) || fallback` never falls back. Use this instead.
 */
export const tr = (key, fallback) => {
  const v = label(key);
  return !v || v === key || !String(v).trim() ? fallback : v;
};

export function getUsersFromTextInput(appController, text) {
  if (!text) return [];
  let findedUsers = [];
  appController.states.studyGroup.activeGroup.members.forEach((member) => {
    text.includes(member.nickname) && findedUsers.push(member.userId);
  });
  return findedUsers;
}

export function makeLabelDictionary(r, fromCache = false) {
  if (!r.labels || r.labels?.length === 0) return r;
  let labelData = r.labels;
  const isKeyVal = labelData?.[0]?.key && labelData?.[0]?.val;
  let dictionary = !isKeyVal
    ? labelData
    : Object.values(labelData).reduce((obj, item) => {
        obj[item.key] = item.val;
        return obj;
      }, {});

  r.labels = dictionary;
  //save dictionary to indexedDB as json array, key label.dictionary
  if (!fromCache) setCache({ "label.dictionary": dictionary });
  global.dictionary = dictionary;
  global.dictionaryPartial = false;
  // Last-known copy for the next visit's first paint (labelSeed.seedDictionary).
  storeDictionary(determineLanguage(), dictionary);
  return r;
}

// NOTE: this has always ignored its arguments and returned a random 32-hex
// string — callers like md5(userId) never hashed anything. Behaviour preserved
// verbatim; only the implementation changed.
export function md5() {
  return randomHex(16);
}
// A REAL md5, unlike md5() above: UserAvatar derives the S3 key
// profiles/<md5(username)>.jpg from this, so its output must stay byte-identical
// to what the upload side produces. js-md5 was verified to match
// crypto-browserify exactly for username/email/url/empty inputs.
export function md5hash(string) {
  return md5lib(string);
}

export function moveCaretToEnd(el) {
  if (typeof el.selectionStart == "number") {
    el.selectionStart = el.selectionEnd = el.value.length;
  } else if (typeof el.createTextRange != "undefined") {
    el.focus();
    var range = el.createTextRange();
    range.collapse(false);
    range.select();
  }
}

export function processName(name) {
  return replaceNumbers(
    name
      ?.split(",")
      .reverse()
      .join(" "),
  );
}

export function replaceNumbers(str) {
  if (!str) return "";
  var reps = {
    1: "¹",
    2: "²",
    3: "³",
    4: "⁴",
  };

  return str.replace(/[1-4]/g, (s) => reps[s] || s);
}

export function testJSON(text) {
  if (typeof text !== "string") {
    return false;
  }
  try {
    let r = JSON.parse(text);
    return r;
  } catch (error) {
    return false;
  }
}

export function flattenDescription(text, highlights) {
  if (!text) return null;
  text = text.replace(/{(.*?)\|(.*?)}/g, "$1");
  text = text.replace(/\[(.*?)\|(.*?)\]/g, "$1");
  return renderHTMLContentInFeed(text, highlights);
}

export function renderHTMLContentInFeed(content, highlights) {
  if (!content) content = "";
  content = content.replace(/\[([a-z])\]([0-9]+?)\[\/[a-z]\]/g, "");
  content = content.replace(/\[quote\](.*?)\[\/quote\]/g, " ");
  if (!highlights) highlights = [];

  highlights = highlights.map((string) => {
    return { class: "highlightInFeed", string: string };
  });

  //Process Highlights
  let highlighted = "";
  for (var i in highlights) {
    let highlight = highlights[i];
    let string = highlight.string.replace(/[()]/gi, ".");
    var re = [];

    //sanitize string for regex
    string = string.replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&");

    re.push(new RegExp("(" + string + ")", "giu"));
    for (let i = 4; i >= 1; i--) {
      let start = string
        .match(new RegExp(`^(\\S+\\s){${i}}`, "gi"))
        ?.shift()
        .trim();
      let end = string
        .match(new RegExp(`(\\s\\S+){${i}}\\s*$`, "gi"))
        ?.shift()
        .trim();
      if (start && end)
        re.push(new RegExp("(" + `${start}.*?${end}` + ")", "giu"));
    }
    if (highlighted.match(re)) continue;
    highlighted += highlight.string;
    let regex = null;
    for (let i in re) {
      regex = re[i];
      if (regex.test(content)) break;
    }
    content = content.replace(regex, (string) => {
      return (
        '<span class="highlight ' +
        highlight.class +
        '">' +
        string.trim() +
        "</span>"
      );
    });
  }

  content = content.replace(/_/g, '<span class="indent"></span>');
  content = content.replace(/\s+/g, " ");
  if(/bl<span/.test(content)) return content;
  try{
    return Parser(content);
  }
  catch(e){
    return content;
  }
    
}

export function BlankWord() {
  const [key] = useState(randomHex(20));
  const [width] = useState(Math.round(1 + Math.random() * 8));

  return (
    <span key={key} className="blankWord" style={{ width: width + "em" }}>
      °
    </span>
  );
}

export function BlankParagraph({ min, max }) {
  const [words] = useState(
    new Array(Math.round(min + Math.random() * (max - min))).fill(
      <BlankWord />,
    ),
  );

  return (
    <div className="blankP">
      {words.map((w, i) => (
        <React.Fragment key={i}>{w}</React.Fragment>
      ))}
    </div>
  );
}

export function timeAgoString(unixTimestamp) {
  const numericTimestamp = Number(unixTimestamp);
  if (!Number.isFinite(numericTimestamp) || numericTimestamp <= 0)
    return label("never");

  let now = Math.round(Date.now() / 1000);
  const requestedLocale = label("moment_locale") || "en";
  moment.locale(requestedLocale);
  if (now - numericTimestamp < 60 * 60 * 25 * 5)
    return moment.unix(numericTimestamp).locale(requestedLocale).fromNow();

  let timestamp = date.format(
    new Date(numericTimestamp * 1000),
    label("time_ago_date_format"),
  ); //'ddd, DD MMM YYYY [at] h:mma'

  return timestamp;
}

export function snapSelectionToWord() {
  var sel;

  // Check for existence of window.getSelection() and that it has a
  // modify() method. IE 9 has both selection APIs but no modify() method.
  if (window.getSelection && (sel = window.getSelection()).modify) {
    sel = window.getSelection();
    if (!sel.isCollapsed) {
      // Detect if selection is backwards
      var range = document.createRange();
      range.setStart(sel.anchorNode, sel.anchorOffset);
      range.setEnd(sel.focusNode, sel.focusOffset);
      var backwards = range.collapsed;
      range.detach();

      // modify() works on the focus of the selection
      var endNode = sel.focusNode,
        endOffset = sel.focusOffset;
      sel.collapse(sel.anchorNode, sel.anchorOffset);
      if (backwards) {
        sel.modify("move", "backward", "character");
        sel.modify("move", "forward", "word");
        sel.extend(endNode, endOffset);
        sel.modify("extend", "forward", "character");
        sel.modify("extend", "backward", "word");
      } else {
        sel.modify("move", "forward", "character");
        sel.modify("move", "backward", "word");
        sel.extend(endNode, endOffset);
        sel.modify("extend", "backward", "character");
        sel.modify("extend", "forward", "word");
      }
    }
  } else if ((sel = document.selection) && sel.type !== "Control") {
    var textRange = sel.createRange();
    if (textRange.text) {
      textRange.expand("word");
      // Move the end back to not include the word's trailing space(s),
      // if necessary
      while (/\s$/.test(textRange.text)) {
        textRange.moveEnd("character", -1);
      }
      textRange.select();
    }
  }
}

export function findAncestor(el, sel) {
  while (
    (el = el?.parentElement) &&
    !(el?.matches || el?.matchesSelector).call(el, sel)
  );
  return el;
}

export function newPost(num) {
  //https://jenkins.kckern.info/buildByToken/buildWithParameters?job=BoMOnline_Posts&token=b97541afa471d&NUM=3

  axios.get(
    "https://jenkins.kckern.info/buildByToken/buildWithParameters?job=BoMOnline_Posts&token=b97541afa471d&NUM=" +
      num,
  );
}

export function replies() {
  axios.get(
    "https://jenkins.kckern.info/buildByToken/buildWithParameters?job=BoMOnline_Replies&token=b97541afa471d",
  );
}

export function getCoords(elem) {
  // crossbrowser version
  if (!elem) return { top: 0, left: 0 };
  var box = elem?.getBoundingClientRect();

  var body = document.body;
  var docEl = document.documentElement;

  var scrollTop = window.pageYOffset || docEl.scrollTop || body.scrollTop;
  var scrollLeft = window.pageXOffset || docEl.scrollLeft || body.scrollLeft;

  var clientTop = docEl.clientTop || body.clientTop || 0;
  var clientLeft = docEl.clientLeft || body.clientLeft || 0;

  var top = box.top + scrollTop - clientTop;
  var left = box.left + scrollLeft - clientLeft;

  return { top: Math.round(top), left: Math.round(left) };
}

export function generateFakeProgressData(userIds) {
  return Promise.resolve("Success").then(
    function(value) {
      if (!Array.isArray(userIds)) return [];
      let startedDaysAgo = 20 + Math.floor(Math.random() * 100);
      return userIds.map((user_id) => {
        let current = Math.round(Math.random() * 10000) / 100;
        let cursor = new Date();
        cursor.setDate(cursor.getDate() - startedDaysAgo);

        let dateList = [];

        for (let i = startedDaysAgo; i >= 0; i--) {
          cursor.setDate(cursor.getDate() + 1);
          let dateString = cursor.getTime();
          dateList.push(dateString);
        }

        let progress = [];
        for (let i = 0; i < dateList.length; i++) {
          progress.push([
            dateList[dateList.length - i - 1],
            Math.round(current * 100) / 100,
          ]);
          current -= Math.round(Math.random() * 300) / 100;
          if (current < 0) current = 0;
        }
        return {
          user_id: user_id,
          progress: progress.reverse(),
        };
      });
    },
    () => {},
  );
}

// Hook
export function useWindowSize() {
  // Initialize state with undefined width/height so server and client renders match
  // Learn more here: https://joshwcomeau.com/react/the-perils-of-rehydration/
  const [windowSize, setWindowSize] = useState({
    width: undefined,
    height: undefined,
  });
  useEffect(() => {
    // Handler to call on window resize
    function handleResize() {
      // Set window width/height to state
      setWindowSize({
        width: window.innerWidth,
        height: window.innerHeight,
      });
    }
    // Add event listener
    window.addEventListener("resize", handleResize);
    // Call handler right away so state gets updated with initial window size
    handleResize();
    // Remove event listener on cleanup
    return () => window.removeEventListener("resize", handleResize);
  }, []); // Empty array ensures that effect is only run on mount
  return windowSize;
}

export async function channelAtAGlance(channel) {
  let onsite = [],
    ingroup = [];
  channel.members.filter((m) => {
    if (m.connectionStatus === "online") {
      m.metaData.activeGroup && onsite.push(m);
      m.metaData.activeGroup === channel.url && ingroup.push(m);
    }
    return true;
  });
  return {
    unread: channel.unreadMessageCount,
    members: channel.joinedMemberCount,
    onsite: onsite.length,
    ingroup: ingroup.length,
    loaded: true,
  };
}

export function objectFlip(obj) {
  const ret = {};
  Object.keys(obj).forEach((key) => {
    ret[obj[key]] = key;
  });
  return ret;
}

export function getDaysArray(start, end) {
  for (
    var arr = [], dt = new Date(start);
    dt <= end;
    dt.setDate(dt.getDate() + 1)
  ) {
    arr.push(new Date(dt));
  }
  return arr;
}

export function diffMap(oldMap, newMap) {
  let oldKeys = Object.keys(oldMap);
  let newKeys = Object.keys(newMap);
  let keys = dedupeArray(oldKeys.concat(newKeys)).sort();

  let diff = {};
  for (let i in keys) {
    let key = keys[i];
    let oldVal = oldMap[key] || null;
    let newVal = newMap[key] || null;
    if (oldVal === newVal) continue;
    diff[key] = { oldVal, newVal };
  }
  return diff;
}

export function dedupeArray(a) {
  for (var i = 0; i < a.length; ++i) {
    for (var j = i + 1; j < a.length; ++j) {
      if (a[i] === a[j]) a.splice(j--, 1);
    }
  }

  return a;
}

export function truncate(text, startChars, endChars, maxLength) {
  if (text.length > maxLength) {
    var start = text.substring(0, startChars);
    var end = text.substring(text.length - endChars, text.length);

    return start.trim() + "⋯" + end.trim();
  }
  return text;
}

export function refreshChannel(channel, appController) {
  if (channel.memberCount === 0) return;
  return channel.refresh({ discardSuperseded: true }).then((fresh) => {
    if (!fresh) return;
    try {
      appController.functions.updateListedStudyGroup({ group: fresh });
    } catch (e) {
      console.log("refreshChannel", e);
    }
    return fresh;
  });
}

export function log({ appController, key, val }) {
  BoMOnlineAPI(
    {
      log: {
        token: appController.states.user.token,
        key: key,
        val: val,
      },
    },
    { useCache: false },
  );
}

export function playSound(sound) {
  if (!sound) return true;
  try {
    // sound.play()
    const promise = sound.play();

    if (promise !== undefined) {
      promise.then(() => {}).catch((error) => console.error);
    }
  } catch (err) {}
}


// Avatar load-failure fallback: when a profile image 404s (missing S3 upload,
// retired Sendbird/dicebear-v1 host, etc.) swap to the canonical neutral
// `thumbs` avatar (genUserAvatar) seeded by the user_id hash embedded in the
// failed URL (profiles/<user_id>.jpg, <hash>.svg, …). NOT personas — that style
// is gendered (facial hair/hairstyles). Idempotent + loop-guarded so a fallback
// failure can't re-fire.
export function breakCache({ currentTarget }) {
  if (!currentTarget || currentTarget.dataset.avatarFallback) return;
  currentTarget.dataset.avatarFallback = "1";
  const match = /([0-9a-f]{8,})(?:\.\w+)?(?:[?#].*)?$/i.exec(currentTarget.src || "");
  const seed = match ? match[1] : "user";
  currentTarget.src = genUserAvatar(seed);
}
export async function getFwdUrl(url) {
  console.log("Url", url);
  return fetch(url)
    .then((r) => r)
    .then((data) => data.url.replace(/\?.*?$/, ""))
    .catch((err) => {
      throw new Error(err);
    });
}


export function isMobile() {
  return ((window.innerWidth <= 900));
}


// Maximum length (characters) of a user comment / chat message. The DB column is
// TEXT (65535 bytes) so this is an abuse/robustness UI cap, not a storage limit.
// Enforced at every send site (Study.js verse composer, StudyChat.js hall/DM
// composer) and server-side in postMessage as the clean trust boundary.
export const MAX_MESSAGE_LENGTH = 2000;


export function useSwipe(input){
  const [touchStart, setTouchStart] = useState(0);
  const [touchEnd, setTouchEnd] = useState(0);

  const minSwipeDistance = 50;

  const onTouchStart = (e) => {
      setTouchEnd(0); // otherwise the swipe is fired even with usual touch events
      setTouchStart(e.targetTouches[0].clientX);
  }

  const onTouchMove = (e) => setTouchEnd(e.targetTouches[0].clientX);

  const onTouchEnd = () => {
      if (!touchStart || !touchEnd) return;
      const distance = touchStart - touchEnd;
      const isLeftSwipe = distance > minSwipeDistance;
      const isRightSwipe = distance < -minSwipeDistance;
      if (isLeftSwipe) {
          input.onSwipedLeft();
      }
      if (isRightSwipe) {
          input.onSwipedRight();
      }
  }

  return {
      onTouchStart,
      onTouchMove,
      onTouchEnd
  }
}





export const convertRomanNumeralToInt = (num) => {
  const isAlreadyInt = typeof num === "number";
  if (isAlreadyInt) return num;
  const isAlreadyNumericString = /^\d+$/.test(num);
  if (isAlreadyNumericString) return parseInt(num);
  const romanNumeralMap = [
    { numeral: "M", value: 1000 },
    { numeral: "CM", value: 900 },
    { numeral: "D", value: 500 },
    { numeral: "CD", value: 400 },
    { numeral: "C", value: 100 },
    { numeral: "XC", value: 90 },
    { numeral: "L", value: 50 },
    { numeral: "XL", value: 40 },
    { numeral: "X", value: 10 },
    { numeral: "IX", value: 9 },
    { numeral: "V", value: 5 },
    { numeral: "IV", value: 4 },
    { numeral: "I", value: 1 },
  ];

  let result = 0;
  let number = num.toUpperCase();

  for (let i = 0; i < romanNumeralMap.length; i++) {
    const { numeral, value } = romanNumeralMap[i];
    while (number.indexOf(numeral) === 0) {
      result += value;
      number = number.replace(numeral, "");
    }
  }
  return result;

}


export const convertIntToRomanNumeral = (int, lowercase=false) => {
  int = Math.abs(int);
  const romanNumeralMap = [
    { numeral: "M", value: 1000 },
    { numeral: "CM", value: 900 },
    { numeral: "D", value: 500 },
    { numeral: "CD", value: 400 },
    { numeral: "C", value: 100 },
    { numeral: "XC", value: 90 },
    { numeral: "L", value: 50 },
    { numeral: "XL", value: 40 },
    { numeral: "X", value: 10 },
    { numeral: "IX", value: 9 },
    { numeral: "V", value: 5 },
    { numeral: "IV", value: 4 },
    { numeral: "I", value: 1 },
  ];

  let result = "";
  let number = int;

  for (let i = 0; i < romanNumeralMap.length; i++) {
    const { numeral, value } = romanNumeralMap[i];
    result += numeral.repeat(Math.floor(number / value));
    number %= value;
  }
  if(lowercase) result = result.toLowerCase();
  return result
}
