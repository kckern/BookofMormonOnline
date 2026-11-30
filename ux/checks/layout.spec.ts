// layout (WP1 slice): horizontal overflow <= 1px on phone/tablet. CLS, tap targets, grid shape arrive in WP4.
import { test } from "@playwright/test";
import { PROJECTS } from "../matrix.ts";
import { selectedRoutes, routeRunsOn } from "../lib/select.ts";
import { openRoute, netProblems } from "../lib/harness.ts";
import { overflow, overflowCulprits } from "../lib/geometry.ts";
import { emit } from "../lib/report.ts";

const CHECK = "layout";

for (const route of selectedRoutes()) {
  test(`${CHECK} ${route.id}`, async ({ page, context }, testInfo) => {
    const project = PROJECTS.find((p) => p.id === testInfo.project.name)!;
    const row = { check: CHECK, routeId: route.id, project: project.id };
    if (!routeRunsOn(route, project.id) || !project.isMobile) { emit({ ...row, status: "skip" }); test.skip(); }

    const o = await openRoute(page, context, route, project);
    const { infra } = netProblems(o.net);
    if (!o.ready) infra.unshift(`ready selector never became visible: ${route.ready}`);
    if (infra.length) {
      emit({ ...row, status: "infra", details: infra.map((note) => ({ note })) });
      if (!o.ready) throw new Error(infra[0]);
      return;
    }
    const px = await overflow(page);
    const bad = px > 1;
    emit({
      ...row,
      status: bad ? "fail" : "pass",
      metrics: { overflowPx: px },
      details: bad ? (await overflowCulprits(page)).map((note) => ({ note })) : [],
    });
  });
}
