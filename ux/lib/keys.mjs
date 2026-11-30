// Fixture keying shared by the replay layer (network.ts), the recorder and lint (spec 2.2).
import { createHash } from "node:crypto";

/** Collapse whitespace, drop __typename selections. Stable for the same query source. */
export function normalise(query) {
  // Guest tokens are per-visitor random: strip so keys are stable (and no token is ever committed in `query`).
  return String(query).replace(/\btoken\s*:\s*"[^"]*"/g, 'token:""').replace(/\b__typename\b/g, " ").replace(/\s+/g, " ").replace(/\s*([{}(),:])\s*/g, "$1").trim();
}

export function keyOf(lang, query) {
  return createHash("sha1").update(`${lang}|${normalise(query)}`).digest("hex");
}

/** Language from /graphql or /graphql/{lang}. */
export function langOfPath(pathname) {
  const m = /^\/graphql\/([a-z]{2,3})\/?$/.exec(pathname);
  return m ? m[1] : "en";
}

/** Top-level root fields of a (possibly aliased) GraphQL document, in order. */
export function rootFields(query) {
  const q = String(query).replace(/#[^\n]*/g, "").replace(/"(?:[^"\\]|\\.)*"/g, '""');
  const out = [];
  let depth = 0, i = 0, expectName = true;
  // Find the first '{' (operation body) then read depth-1 names.
  const start = q.indexOf("{");
  if (start < 0) return out;
  depth = 1; i = start + 1;
  let paren = 0;
  while (i < q.length && depth > 0) {
    const ch = q[i];
    if (ch === "(") paren++;
    else if (ch === ")") paren--;
    else if (paren === 0) {
      if (ch === "{") depth++;
      else if (ch === "}") { depth--; expectName = true; }
      else if (depth === 1 && expectName && /[A-Za-z_]/.test(ch)) {
        const m = /^[A-Za-z_]\w*(\s*:\s*[A-Za-z_]\w*)?/.exec(q.slice(i));
        // aliased "alias: field" -> the alias is the response key; use the alias (matches body.data keys).
        out.push(m[0].split(":")[0].trim());
        i += m[0].length; expectName = false; continue;
      }
    }
    i++;
  }
  return out;
}

/** Root fields that may carry user content (spec 2.5.1). Matched case-insensitively on the field name. */
export const DENYLIST = [
  /^homefeed$/i, /feed/i, /^channel/i, /^message/i, /^notification/i, /^users?$/i, /^profile/i,
  /^member/i, /leaderboard/i, /group/i, /^botlist$/i, /readstate/i, /progress/i, /studyhall/i, /^dm/i,
  /bookmark/i,
  // tokenSignIn (public startup: dictionary + lists) is NOT denylisted; its guest response is clean and scrub catches leaks.
];

export function denylisted(fields) {
  return fields.filter((f) => DENYLIST.some((re) => re.test(f)));
}

export function setSig(fields) {
  return [...new Set(fields)].sort().join(",");
}
