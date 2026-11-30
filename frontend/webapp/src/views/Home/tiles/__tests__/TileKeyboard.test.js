// UX pack A (spec §5 row 9): Home tile controls are real, keyboard-operable
// interactives, and no tile hides a click handler on a non-interactive element.
import "@testing-library/jest-dom";
import React from "react";
import fs from "node:fs";
import path from "node:path";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { RevealProvider } from "../_ds/Reveal";
import ExpandableText from "../ExpandableText";
import TileCTA from "../_ds/TileCTA";
import TileDeepLink from "../_ds/TileDeepLink";

beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, "scrollHeight", { configurable: true, get: () => 500 });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => 100 });
});

describe("tile CTA keyboard operation", () => {
  it("Read more is a Tab stop and Enter / Space toggle it (same handler as click)", () => {
    render(
      <RevealProvider>
        <ExpandableText lines={2}><span>text that overflows the clamp box</span></ExpandableText>
      </RevealProvider>
    );
    userEvent.tab();
    const btn = screen.getByRole("button", { name: "Read more" });
    expect(btn).toHaveFocus();
    userEvent.type(btn, "{enter}", { skipClick: true });
    expect(btn).toHaveAttribute("aria-expanded", "true");
    userEvent.type(btn, "{space}", { skipClick: true });
    expect(btn).toHaveAttribute("aria-expanded", "false");
  });

  it("the deeplink CTA is a real link reachable by Tab, with a name", () => {
    render(<MemoryRouter><TileDeepLink to="/people/nephi" name="Nephi" verb="open" /></MemoryRouter>);
    userEvent.tab();
    const link = screen.getByRole("link", { name: "Open Nephi" });
    expect(link).toHaveFocus();
  });

  it("button CTA fires onClick for Enter and Space; link CTA never nests a button", () => {
    const onClick = vi.fn();
    const { container } = render(
      <MemoryRouter>
        <TileCTA variant="reveal" verb="readMore" onClick={onClick} />
        <TileCTA variant="deeplink" verb="open" name="X" to="/x" />
      </MemoryRouter>
    );
    const btn = screen.getByRole("button", { name: "Read more" });
    btn.focus();
    userEvent.type(btn, "{enter}", { skipClick: true });
    expect(onClick).toHaveBeenCalledTimes(1);
    userEvent.type(btn, "{space}", { skipClick: true });
    expect(onClick).toHaveBeenCalledTimes(2);
    expect(container.querySelectorAll("a button, button a, button button, a a")).toHaveLength(0);
  });
});

// Static regression guard (cheap stand-in for axe `nested-interactive` /
// `click-events-have-key-events`): scan every tile source for JSX elements that
// carry onClick but are not natively interactive and have no role + tabIndex.
function nonInteractiveClickTags(file) {
  const src = fs.readFileSync(file, "utf8");
  const out = [];
  const re = /<(div|span|img|li|p|section|article|svg|g)\b/g;
  let m;
  while ((m = re.exec(src))) {
    // read the opening tag, honouring {...} so `=>` inside handlers is skipped
    let i = m.index + m[0].length;
    let depth = 0;
    let q = null;
    for (; i < src.length; i += 1) {
      const c = src[i];
      if (q) { if (c === q) q = null; continue; }
      if (depth === 0 && (c === '"' || c === "'")) { q = c; continue; }
      if (c === "{") depth += 1;
      else if (c === "}") depth -= 1;
      else if (c === ">" && depth === 0) break;
    }
    const tag = src.slice(m.index, i + 1);
    if (/\bonClick=/.test(tag) && !/\brole=/.test(tag)) {
      out.push(`${path.basename(file)}:${src.slice(0, m.index).split("\n").length} ${m[1]}`);
    }
  }
  return out;
}

describe("tiles never put onClick on non-interactive elements", () => {
  const dir = path.resolve(__dirname, "..");
  const files = fs.readdirSync(dir).filter((f) => /\.jsx?$/.test(f)).map((f) => path.join(dir, f));

  it("scanner positive control: flags a div with onClick, ignores a button and a role=button div", () => {
    const tmp = path.join(fs.mkdtempSync(path.join(require("node:os").tmpdir(), "tk-")), "T.js");
    fs.writeFileSync(tmp, [
      "const a = <div className='x' onClick={() => go(1)}>a</div>;",
      "const b = <button onClick={go}>b</button>;",
      "const c = <div role='button' tabIndex={0} onClick={go}>c</div>;",
    ].join("\n"));
    expect(nonInteractiveClickTags(tmp)).toEqual(["T.js:1 div"]);
  });

  it("scans the tile sources", () => {
    expect(files.length).toBeGreaterThan(20);
  });

  it("no <div|span|img|li onClick> without a role in any tile", () => {
    const offenders = files.flatMap(nonInteractiveClickTags);
    expect(offenders).toEqual([]);
  });
});
