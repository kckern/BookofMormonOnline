// Connect middleware: answer exactly `path` with an empty JS file (does nothing when path is null).
// Used by vite.config.mjs so the dev/preview servers don't answer the analytics script path with
// index.html (which the browser then executes as JavaScript).
export const noopScript = (path) => (req, res, next) => {
  if (!path || (req.url || "").split("?")[0] !== path) return next();
  res.setHeader("Content-Type", "application/javascript; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end("/* analytics script disabled on the dev/preview server */");
};
