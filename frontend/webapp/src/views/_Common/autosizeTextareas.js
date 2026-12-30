/**
 * Grow each textarea to fit its content as the reader types. Returns a detach function: call it from
 * the owning effect's cleanup. (Feed.js used to re-attach a fresh closure to EVERY textarea on the
 * page on each feed reload and never detach, so listeners piled up per group switch — lifecycle
 * audit 2026-11-30.)
 */
function onInput() {
  this.style.height = "auto";
  this.style.height = this.scrollHeight + "px";
}

export default function autosizeTextareas(elements) {
  const list = Array.from(elements || []);
  for (const el of list) {
    el.setAttribute("style", "height:" + el.scrollHeight + "px;overflow-y:hidden;");
    // one shared handler: a second attach to the same element is a no-op in the DOM
    el.addEventListener("input", onInput, false);
  }
  return () => list.forEach((el) => el.removeEventListener("input", onInput, false));
}
