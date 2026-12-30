// Study-group "started studying" alert preferences (spec 2026-11-30 §5.4-5.5).
// Thin wrappers over BoMOnlineAPI that normalise its result shape and turn a
// GraphQL error into a rejection, so callers can roll back optimistic toggles.
import BoMOnlineAPI from "src/models/BoMOnlineAPI";

export const DEFAULT_STUDY_ALERT_PREFS = Object.freeze({
  share: false,
  receive: true,
  mutedGroups: [],
  prompted: false,
  groups: [],
});

function unwrap(result, key) {
  if (!result || result.error) throw new Error("study alert preferences request failed");
  const raw = result[key];
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value || typeof value !== "object") throw new Error("study alert preferences unavailable");
  return {
    share: !!value.share,
    receive: value.receive !== false,
    mutedGroups: Array.isArray(value.mutedGroups) ? value.mutedGroups : [],
    prompted: !!value.prompted,
    groups: Array.isArray(value.groups) ? value.groups.filter(Boolean) : [],
  };
}

export async function fetchStudyAlertPrefs(token) {
  const result = await BoMOnlineAPI({ studyAlertPreferences: true }, { useCache: false, authToken: token });
  return unwrap(result, "studyAlertPreferences");
}

/** patch: any of { share, receive, prompted } and/or { channelUrl, muted }. */
export async function saveStudyAlertPrefs(token, patch) {
  const result = await BoMOnlineAPI({ setStudyAlertPreferences: patch }, { useCache: false, authToken: token });
  return unwrap(result, "setStudyAlertPreferences");
}

/** The local mirror of a mutation, used for optimistic updates. */
export function applyStudyAlertPatch(prefs, patch) {
  const next = { ...prefs };
  for (const k of ["share", "receive", "prompted"]) {
    if (typeof patch[k] === "boolean") next[k] = patch[k];
  }
  if (patch.channelUrl) {
    const muted = patch.muted !== false;
    const set = new Set(prefs.mutedGroups || []);
    if (muted) set.add(patch.channelUrl); else set.delete(patch.channelUrl);
    next.mutedGroups = [...set];
    next.groups = (prefs.groups || []).map((g) => (g.channelUrl === patch.channelUrl ? { ...g, muted } : g));
  }
  return next;
}
