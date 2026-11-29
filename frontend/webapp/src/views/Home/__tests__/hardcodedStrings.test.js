import fs from "node:fs";
import path from "node:path";
import { describe, test, expect } from "vitest";

// Every user-visible string in a Home tile goes through label()/labelOr()/tr()
// so non-English hosts translate it. Flags JSX text and aria-label/alt/title
// string literals that contain English words and aren't routed through them.
const TILES = path.resolve(__dirname, "../tiles");
const files = fs.readdirSync(TILES).filter((f) => /\.jsx?$/.test(f));
const ALLOW = new Set([/* "file.js:Some literal" entries, each with a reason comment */]);

const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
const found = (src) => {
  const out = [];
  // aria-label="Foo bar", alt="Foo bar", title="Foo bar"
  for (const m of src.matchAll(/\b(?:aria-label|alt|title|placeholder)="([A-Za-z][^"{}]*[A-Za-z])"/g)) out.push(m[1]);
  // >Some text<  (JSX text with at least two letters, not an expression)
  for (const m of src.matchAll(/>\s*([A-Z][A-Za-z’'.,!?-]+(?:\s+[A-Za-z’'.,!?-]+)+)\s*</g)) out.push(m[1]);
  return out;
};

describe("Home tiles have no hardcoded English", () => {
  test.each(files)("%s", (f) => {
    const src = strip(fs.readFileSync(path.join(TILES, f), "utf8"));
    const bad = found(src).filter((s) => !ALLOW.has(`${f}:${s}`));
    expect(bad).toEqual([]);
  });
});
