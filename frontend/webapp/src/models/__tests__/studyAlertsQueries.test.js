import { describe, expect, test } from "vitest";
import { prepareQueries } from "../GraphQLQueries";

describe("study alert GraphQL builders", () => {
  test("query selects prefs and groups", () => {
    const [q] = prepareQueries({ studyAlertPreferences: true });
    expect(q.type).toBe("studyAlertPreferences");
    expect(q.query).toMatch(/^studyAlertPreferences \{ share receive mutedGroups prompted groups \{ channelUrl name muted \} \}$/);
  });
  test("mutation passes only the given args, with a JSON-escaped channelUrl", () => {
    const [q] = prepareQueries({ setStudyAlertPreferences: { channelUrl: 'p"1', muted: false } });
    expect(q.query).toContain('setStudyAlertPreferences(muted: false, channelUrl: "p\\"1")');
    const [s] = prepareQueries({ setStudyAlertPreferences: { share: true, prompted: true, bogus: 1 } });
    expect(s.query).toContain("setStudyAlertPreferences(share: true, prompted: true)");
    expect(s.query.startsWith("mutation {")).toBe(true);
  });
});
