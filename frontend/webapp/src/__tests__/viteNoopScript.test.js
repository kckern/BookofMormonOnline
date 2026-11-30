import { noopScript } from "../../config/noopScript.mjs";

const run = (path, url) => {
  const res = { headers: {}, body: null, setHeader(k, v) { this.headers[k] = v; }, end(b) { this.body = b; } };
  let nexted = false;
  noopScript(path)({ url }, res, () => { nexted = true; });
  return { res, nexted };
};

test("answers exactly the configured path with an empty, uncached script", () => {
  const { res, nexted } = run("/abc123.js", "/abc123.js?x=1");
  expect(nexted).toBe(false);
  expect(res.headers["Content-Type"]).toMatch(/javascript/);
  expect(res.headers["Cache-Control"]).toBe("no-store");
  expect(res.body).toMatch(/^\/\*.*\*\/$/); // a comment only: executing it is a no-op
});

test("passes every other request through (and everything when no path is configured)", () => {
  expect(run("/abc123.js", "/abc123.jsx").nexted).toBe(true);
  expect(run("/abc123.js", "/other.js").nexted).toBe(true);
  expect(run(null, "/abc123.js").nexted).toBe(true);
});
