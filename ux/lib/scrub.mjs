// Privacy scrubber shared by the recorder and `ux:lint` (spec 2.5). Pure functions, no I/O.
// Public repo: nothing that looks like user data, a credential or an internal host may be committed.

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;
const JWT = /\beyJ[A-Za-z0-9_-]{8,}(?:\.[A-Za-z0-9_-]{4,}){0,2}/g;
const BEARER = /\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/gi; // pragma: allowlist secret (regex that scrubs bearer tokens, not a credential)
const IPV4 = /(?<![\w.])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?![\w.])/g;
const IPV6 = /(?<![\w:])(?:[A-Fa-f0-9]{1,4}:){4,7}[A-Fa-f0-9]{1,4}(?![\w:])/g;
const USER_KEYS = new Set(["user_id", "userid", "nickname", "avatar"]);
// Our own deployment hosts are normalised, not "findings": scripture/commentary markdown links to them.
const OWN_HOST = /https?:\/\/(?:[a-z0-9-]+\.)*(?:bookofmormon\.online|kckern\.net|scripture\.guide)(?::\d+)?/gi;
export const NEUTRAL_HOST = "https://example.org";

/**
 * Walk `value`; return { value, hits, normalised }. `hits` are findings that need a human
 * (exit 3): [{ path, kind }]. `normalised` counts host rewrites (informational).
 * opts.keys=false skips the key-name rule (hand-written synthetic data uses obviously fake names).
 */
export function scrub(value, { keys = true } = {}) {
  const hits = [];
  let normalised = 0;
  const walk = (v, path) => {
    if (typeof v === "string") {
      let s = v;
      if (OWN_HOST.test(s)) { OWN_HOST.lastIndex = 0; s = s.replace(OWN_HOST, NEUTRAL_HOST); normalised++; }
      OWN_HOST.lastIndex = 0;
      for (const [kind, re] of [["email", EMAIL], ["jwt", JWT], ["bearer", BEARER], ["ipv4", IPV4], ["ipv6", IPV6]]) {
        re.lastIndex = 0;
        if (re.test(s)) { hits.push({ path, kind }); re.lastIndex = 0; s = s.replace(re, "[redacted]"); }
        re.lastIndex = 0;
      }
      return s;
    }
    if (Array.isArray(v)) return v.map((x, i) => walk(x, `${path}[${i}]`));
    if (v && typeof v === "object") {
      const o = {};
      for (const [k, x] of Object.entries(v)) {
        if (keys && USER_KEYS.has(k.toLowerCase()) && x != null && x !== "" && x !== "[redacted]") {
          hits.push({ path: `${path}.${k}`, kind: "user-key" });
          o[k] = "[redacted]";
        } else o[k] = walk(x, `${path}.${k}`);
      }
      return o;
    }
    return v;
  };
  const out = walk(value, "$");
  return { value: out, hits, normalised };
}

/** Read-only check used by lint: findings in already-written text, never mutating. */
export function findings(value, opts) {
  const { hits } = scrub(value, opts);
  return hits;
}
