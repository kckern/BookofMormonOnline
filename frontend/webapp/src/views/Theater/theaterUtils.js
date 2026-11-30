// Pure helpers for the Theater view. Theater.js itself cannot be imported
// under jsdom (audio APIs), so testable logic lives here.

const NOTE_SOURCES = [192, 193];
const EXCLUDED_SOURCES = [41, 161, 162, 163, 164, 165, 166];
const SECONDS_BETWEEN_COMMENTS = 5;

// Filter an item's commentary to displayable comments, capped to the clip
// duration, in a random order. Shuffle is injected for testability.
export function buildCommentQueue(coms, blacklist, durationSeconds, random = Math.random) {
  const filtered = (coms || [])
    .filter(c => {
      const sourceId = parseInt(c.id.toString().substr(5, 3));
      if (!c.preview?.trim()) return false;
      if (NOTE_SOURCES.includes(sourceId)) return true;
      if ([...(blacklist || []), ...EXCLUDED_SOURCES].includes(sourceId)) return false;
      return true;
    })
    .sort((a, b) => a.preview.length - b.preview.length);
  const allowedMessageCount = durationSeconds / SECONDS_BETWEEN_COMMENTS;
  return filtered.slice(0, allowedMessageCount).sort(() => random() - 0.5);
}

// Opacity of the Illustrations panel's art. Each passage's art fades in over
// its first `buffer` seconds and out over its last. Before anything has played
// (posterMode) the first image is shown as a still poster instead of a black
// panel, and the passage that was the poster skips its fade-in when playback
// starts, so pressing Play doesn't blink the image out and back.
export function artOpacity({ currentTime, currentDuration, buffer = 2, posterMode = false, skipFadeIn = false }) {
  if (posterMode) return 1;
  const t = currentTime || 0;
  let opacity = 1;
  if (t < buffer && !skipFadeIn) opacity = t / buffer;
  if (currentDuration && t > currentDuration - buffer)
    opacity = Math.min(opacity, Math.max(0, (currentDuration - t) / buffer));
  return opacity;
}
