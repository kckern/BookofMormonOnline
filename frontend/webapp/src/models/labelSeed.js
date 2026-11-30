// Synchronous label seed for the first paint.
//
// The label dictionary comes from the network preload (~1-2s on a cold visit)
// or from IndexedDB (async), so the shell's first frames used to render with
// no labels: the sidebar showed bare icons, then every nav label, "Guest" and
// the header title popped in and pushed things sideways. This seeds
// `global.dictionary` before React renders:
//   1. the last full dictionary this browser saw for this language
//      (localStorage, written whenever the real dictionary loads), else
//   2. for English only, a small static baseline of the shell's own labels.
// The baseline is partial, so `global.dictionaryPartial` is set and label()
// answers " " (its pre-load placeholder) for keys it lacks instead of echoing
// raw keys. Every storage access is guarded: private mode, quota, disabled
// storage or corrupt JSON all fall through to the next option.

const STORAGE_PREFIX = "labels.v1.";
// A stored dictionary smaller than this is treated as junk (the real one has
// over a thousand keys).
const MIN_STORED_KEYS = 50;

// English shell labels, copied from the live dictionary (2026-11-29). Only the
// shell's own chrome: sidebar, header, phone bottom bar, user block.
export const SHELL_LABELS_EN = Object.freeze({
  audio_off: "Audio narration is off",
  audio_on: "Audio narration is on",
  completed: "Completed",
  groups: "Groups",
  guest: "Guest",
  home_title: "Book of Mormon Online",
  lang_code: "en",
  lang_select: "Select Language",
  loading: "Loading...",
  loading_user: "Loading user...",
  menu_about: "About",
  menu_analysis: "Analysis",
  menu_audit: "Translations",
  menu_community: "Discussions",
  menu_contact: "Contact",
  menu_contents: "Contents",
  menu_discover: "Discover",
  menu_fax: "Facsimiles",
  menu_history: "History",
  menu_home: "Home",
  menu_map: "Map",
  menu_matters: "Matters",
  menu_more: "More",
  menu_network: "Relationships",
  menu_people: "People",
  menu_places: "Places",
  menu_read: "Read",
  menu_search: "Search",
  menu_study: "Study",
  menu_text: "Full Text",
  menu_theater: "Theater",
  menu_theology: "Theology",
  menu_timeline: "Timeline",
  network_failure: "Network failure",
  no_notifications: "No notifications",
  notifications: "Notifications",
  search: "Search",
  started: "Started",
  title_more: "Additional Contents",
  user: "User",
  user_history: "User History",
  user_prefs: "User preferences",
});

function defaultStorage() {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null; // access itself can throw (blocked site data)
  }
}

export function storageKey(lang) {
  return STORAGE_PREFIX + (lang || "en");
}

export function readStoredDictionary(lang, storage = defaultStorage()) {
  if (!storage) return null;
  try {
    const raw = storage.getItem(storageKey(lang));
    if (!raw) return null;
    const dict = JSON.parse(raw);
    if (!dict || typeof dict !== "object" || Array.isArray(dict)) return null;
    if (Object.keys(dict).length < MIN_STORED_KEYS) return null;
    return dict;
  } catch {
    return null;
  }
}

export function storeDictionary(lang, dictionary, storage = defaultStorage()) {
  if (!storage || !dictionary || typeof dictionary !== "object") return false;
  if (Object.keys(dictionary).length < MIN_STORED_KEYS) return false;
  try {
    storage.setItem(storageKey(lang), JSON.stringify(dictionary));
    return true;
  } catch {
    return false; // quota / disabled storage: the seed is a nicety
  }
}

/**
 * Seed target.dictionary before the first render. Never overwrites a
 * dictionary that is already loaded. Returns which source was used:
 * "existing" | "stored" | "baseline" | "none".
 */
export function seedDictionary(lang, { target = globalThis, storage = defaultStorage() } = {}) {
  if (target.dictionary) return "existing";
  const stored = readStoredDictionary(lang, storage);
  if (stored) {
    target.dictionary = stored;
    target.dictionaryPartial = false;
    return "stored";
  }
  if ((lang || "en") === "en") {
    target.dictionary = { ...SHELL_LABELS_EN };
    target.dictionaryPartial = true;
    return "baseline";
  }
  return "none";
}
