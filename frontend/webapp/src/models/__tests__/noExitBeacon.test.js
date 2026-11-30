import fs from "node:fs";
import path from "node:path";

// The old `closetab` beacon (navigator.sendBeacon to /graphql on beforeunload) was rejected with
// HTTP 415 on every page (text/plain body) and the backend resolver did nothing with it. Guard
// against it coming back (ClickUp 14ymvzx7x1q).
const SRC = path.resolve(__dirname, "../..");
const walk = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === "__tests__" || e.name === "node_modules" ? [] : walk(p);
    return /\.(js|jsx)$/.test(e.name) && !/\.test\./.test(e.name) ? [p] : [];
  });

test("no source file sends a closetab beacon", () => {
  const offenders = walk(SRC).filter((f) => /closetab|exitBeacon/.test(fs.readFileSync(f, "utf8").replace(/\/\/.*$/gm, "")));
  expect(offenders.map((f) => path.relative(SRC, f))).toEqual([]);
});

test("nothing posts a string body to /graphql with sendBeacon (that is sent as text/plain and gets a 415)", () => {
  const offenders = walk(SRC).filter((f) => /sendBeacon\s*\(\s*GraphQLApiUrl/.test(fs.readFileSync(f, "utf8")));
  expect(offenders.map((f) => path.relative(SRC, f))).toEqual([]);
});
