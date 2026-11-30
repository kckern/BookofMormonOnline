const { test, expect, getEvents, waitForEvent, getFixture } = require("./fixtures");

const COMMENTARY_ID = getFixture("commentaryId");

test("commentary deep-link emits the expected sequence", async ({ instrumentedPage: page }) => {
  test.skip(COMMENTARY_ID === "REPLACE_ME", "Set E2E_COMMENTARY_ID to run");
  await page.goto(`/commentary/${COMMENTARY_ID}`);
  await waitForEvent(page, "initPageItem:callback");
  const events = await getEvents(page);
  const names = events.map(e => e.name);
  expect(names).toContain("initPageItem:enter");
  // The outer scroll is now driven by the page scroll manager (it replaced the old
  // initPageItem:outerScrollDone event), so the scroll campaign must finish before the callback.
  expect(names).toContain("scrollManager:campaignEnd");
  expect(names).toContain("initPageItem:callback");
  expect(names.indexOf("initPageItem:enter")).toBeLessThan(names.indexOf("scrollManager:campaignEnd"));
  expect(names.indexOf("scrollManager:campaignEnd")).toBeLessThan(names.indexOf("initPageItem:callback"));
});
