// smoke: every route reaches `ready`, 0 pageerror, theme attribute matches the project, console.error ratchet.
import { test } from "@playwright/test";
import { PROJECTS } from "../matrix.ts";
import { selectedRoutes, routeRunsOn } from "../lib/select.ts";
import { openRoute, netProblems, baselineKey, loadBaseline, UPDATE_BASELINE, MODE } from "../lib/harness.ts";
import { compare } from "../lib/baseline.ts";
import { emit, type Row } from "../lib/report.ts";

const CHECK = "smoke";

for (const route of selectedRoutes()) {
  test(`${CHECK} ${route.id}`, async ({ page, context }, testInfo) => {
    const project = PROJECTS.find((p) => p.id === testInfo.project.name)!;
    if (!routeRunsOn(route, project.id)) { emit({ check: CHECK, routeId: route.id, project: project.id, status: "skip" }); test.skip(); }

    const o = await openRoute(page, context, route, project);
    const { infra, warn } = netProblems(o.net);
    const base: Row = { check: CHECK, routeId: route.id, project: project.id, status: "pass", details: [] };
    const metrics = { readyMs: o.readyMs, pageErrors: o.pageErrors.length, consoleErrors: o.consoleErrors.length, httpErrors: o.httpErrors.length, replayed: o.net.replayed, theme: o.theme ?? "none" };

    if (!o.ready) infra.unshift(`ready selector never became visible: ${route.ready}`);
    if (infra.length) {
      emit({ ...base, status: "infra", metrics, details: infra.map((note) => ({ note })) });
      // a ready timeout may be a slow start: let Playwright retry once. Fixture misses are deterministic.
      if (!o.ready) throw new Error(infra[0]);
      return;
    }

    const fails: string[] = [];
    if (o.pageErrors.length) fails.push(`pageerror x${o.pageErrors.length}: ${o.pageErrors[0]}`);
    if (o.theme !== project.theme) fails.push(`data-theme is ${o.theme}, project wants ${project.theme}`);
    const v = compare(o.consoleErrors.length, loadBaseline("console"), baselineKey(route.id, project.id));
    // The baseline is measured on the production build (fixture mode). The Vite dev server (live mode) emits
    // React dev-only warnings, so there the ratchet is advisory.
    if (!v.ok && !UPDATE_BASELINE) (MODE === "fixture" ? fails : warn).push(`console.error ${v.current} > baseline ${v.allowed}: ${o.consoleErrors[0]}`);

    const details = [...fails, ...warn].map((note) => ({ note }));
    emit({
      ...base,
      status: fails.length ? "fail" : warn.length ? "warn" : "pass",
      metrics: { ...metrics, mode: MODE },
      baseline: { consoleErrors: v.allowed },
      details,
    });
  });
}
