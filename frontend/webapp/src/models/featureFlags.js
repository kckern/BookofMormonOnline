/** @format */
import { isEnabled } from './flags';

// One build can serve multiple domains. Dotted entries match a whole host.
// Short entries also include language variants such as staging-ko.
const BUILD_FLAG = process.env.REACT_APP_USE_MESSENGER === 'true';
const MESSENGER_HOSTS = (process.env.REACT_APP_MESSENGER_HOSTS || 'bookofmormon.online,staging,bom,localhost')
  .split(',')
  .map((h) => h.trim())
  .filter(Boolean);

// Loopback and RFC1918 private-network hosts — always-on so LAN access to a
// dev box (e.g. http://10.0.0.x:8200) gets the full feature set without
// needing a hostname or build-flag override.
const PRIVATE_HOST = /^(localhost$|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|::1$)/;

const currentPath = () => typeof window === 'undefined' ? '' : window.location.pathname;
const currentHost = () => typeof window === 'undefined' ? '' : window.location.host;

export function isUnlistedMessengerPath(path = currentPath()) {
  return path === '/home/feed' || path.startsWith('/home/feed/');
}

function enabledHost(rawHost) {
  if (BUILD_FLAG) return true;
  if (!rawHost) return false;
  const host = rawHost.startsWith('[')
    ? rawHost.slice(1, rawHost.indexOf(']')) // bracketed IPv6: '[::1]:8200' → '::1'
    : rawHost.split(':')[0]; // strip port so 'localhost:8200' → 'localhost'
  if (PRIVATE_HOST.test(host)) return true;
  const subdomain = host.split('.')[0]; // "staging", "staging-ko", "bom", "localhost"
  return MESSENGER_HOSTS.some(
    (h) => h.includes('.') ? host === h : subdomain === h || subdomain.startsWith(`${h}-`),
  );
}

export function messengerAccess(host, pathname) {
  const unlisted = isUnlistedMessengerPath(pathname);
  const general = enabledHost(host);
  return { runtime: general || unlisted, navigation: general && !unlisted };
}

export function isMessengerEnabled(pathname = currentPath()) {
  return messengerAccess(currentHost(), pathname).runtime;
}

export function isMessengerNavigationEnabled(pathname = currentPath()) {
  return messengerAccess(currentHost(), pathname).navigation;
}

/**
 * Cutover flags — honored in PRODUCTION BUILDS ONLY. In dev (`npm start`) and
 * Jest, NODE_ENV !== 'production', so these are always false and nothing is
 * hidden. A single prod build serves both staging and prod, so staging also
 * applies them (accepted). Source of truth: config/features.yml.
 */
export const HIDE_HOME_NAV      = false; // Discover is always in the nav (2026-10-23)
// Everything else is a real, rollout-able flag: see models/flags.js and config/features.yml `flags:`.
export const HIDE_MATTERS_NAV   = !isEnabled('matters');
export const HIDE_HISTORY_NAV   = !isEnabled('history');
export const HIDE_PASSAGE_NOTES = !isEnabled('passageNotes');
export const SHOW_COMMUNITY_FEED = isEnabled('communityFeed');
/** Where the community surface lives: /home/community where the messenger is on, else the public feed. */
export const feedBase = () => (isMessengerNavigationEnabled() ? '/home/community' : '/home/feed');
export const HIDE_TOPICAL_SEARCH = !isEnabled('topicalSearch');
export const HIDE_MAP_STORY_TILE = !isEnabled('mapStoryTile');
export const HIDE_THEOLOGY      = !isEnabled('theology');
export const HIDE_HISTORY_1820S = !isEnabled('history1820s');
