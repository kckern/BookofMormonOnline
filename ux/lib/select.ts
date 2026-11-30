// Route / project selection from the env that bin/ux.mjs sets (UX_ROUTES, UX_TAG).
import { ROUTES, type UxRoute } from "../routes.ts";

const globToRe = (g: string) => new RegExp("^" + g.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*") + "$");

export function selectedRoutes(): UxRoute[] {
  const ids = (process.env.UX_ROUTES || "").split(",").map((s) => s.trim()).filter(Boolean);
  const tag = process.env.UX_TAG || "";
  return ROUTES.filter((r) => {
    if (ids.length && !ids.some((g) => globToRe(g).test(r.id))) return false;
    if (tag && !(r.tags ?? ["pr", "nightly"]).includes(tag as "pr" | "nightly")) return false;
    return true;
  });
}

export function routeRunsOn(route: UxRoute, project: string): boolean {
  return !route.flags?.projects || (route.flags.projects as string[]).includes(project);
}
