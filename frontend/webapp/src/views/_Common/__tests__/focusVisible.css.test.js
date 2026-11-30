import fs from "node:fs";
import path from "node:path";

// jsdom does not apply the app's stylesheets, so guard the focus rules at the source: an element whose
// `:focus` outline is removed must have a visible `:focus-visible` replacement (WCAG 2.4.7).
const css = (f) => fs.readFileSync(path.resolve(__dirname, "..", f), "utf8");

const rule = (source, selector) => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = new RegExp(`${escaped}\\s*\\{([^}]*)\\}`).exec(source);
  return m ? m[1] : null;
};

test("sidebar search input keeps a visible keyboard focus indicator", () => {
  const sidebar = css("Sidebar.css");
  expect(rule(sidebar, ".sidebar .searchbox input:focus")).toMatch(/outline:\s*none/); // the UA ring is removed...
  const visible = rule(sidebar, ".sidebar .searchbox input:focus-visible");
  expect(visible, "no :focus-visible replacement").not.toBeNull();
  expect(visible).toMatch(/outline:\s*2px solid/); // ...and replaced by a real one
  expect(visible).not.toMatch(/outline:\s*(none|0)\b/);
});

test("the scripture card is a programmatic focus target (tabIndex -1 dialog), not a keyboard stop", () => {
  // outline:none on .samplerScriptureCard:focus is therefore fine; its link keeps a gold :focus-visible ring
  const popup = css("ScripturePopup.css");
  expect(popup).toMatch(/\.samplerScriptureReadLink:focus-visible\s*\{[^}]*outline:\s*2px solid/);
  const jsx = fs.readFileSync(path.resolve(__dirname, "..", "ScripturePopup.js"), "utf8");
  expect(jsx).toMatch(/className="samplerScriptureCard"[\s\S]{0,200}tabIndex=\{-1\}/);
});
