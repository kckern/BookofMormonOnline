// Study alerts (spec 2026-11-30 §5.4): Preferences section + one-time share prompt.
import React from "react";
import "@testing-library/jest-dom";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const api = vi.hoisted(() => vi.fn());
vi.mock("src/models/BoMOnlineAPI", () => ({ __esModule: true, default: api, assetUrl: "" }));
vi.mock("src/models/Utils", () => ({ label: (k) => k }));
vi.mock("src/views/Home/tiles/_ds/labelOr", () => ({
  __esModule: true,
  default: (k, fb, ins) => String(fb).replace(/\$(\d+)/g, (m, i) => (ins ? [].concat(ins)[i - 1] : "")),
}));

import StudyAlertPreferences from "../StudyAlertPreferences";
import StudyAlertsPrompt, { shouldPromptForStudyAlerts } from "../StudyAlertsPrompt";
import { applyStudyAlertPatch } from "src/models/studyAlerts";

const GROUPS = [
  { channelUrl: "p1", name: "Morning readers", muted: false },
  { channelUrl: "p2", name: "Zion", muted: false },
];
const prefs = (over = {}) => ({ share: false, receive: true, mutedGroups: [], prompted: false, groups: GROUPS, ...over });

// Server double: holds state, answers the query and applies the mutation.
function server(initial = prefs(), { failMutation = false } = {}) {
  let state = initial;
  api.mockImplementation(async (input, opts) => {
    expect(opts).toMatchObject({ useCache: false, authToken: "tok" });
    if (input.studyAlertPreferences) return { studyAlertPreferences: [state] };
    if (input.setStudyAlertPreferences) {
      if (failMutation) return { error: new Error("nope") };
      state = applyStudyAlertPatch(state, input.setStudyAlertPreferences);
      return { setStudyAlertPreferences: [state] };
    }
    throw new Error("unexpected " + JSON.stringify(input));
  });
  return { get: () => state };
}
const mutations = () => api.mock.calls.filter(([i]) => i.setStudyAlertPreferences).map(([i]) => i.setStudyAlertPreferences);

beforeEach(() => { api.mockReset(); try { localStorage.clear(); } catch (_e) { /* */ } });

describe("StudyAlertPreferences", () => {
  it("renders the defaults: Share off (with disclosure), Receive on, per-group mutes off", async () => {
    server();
    render(<StudyAlertPreferences token="tok" />);
    const share = await screen.findByRole("switch", { name: /Let my private groups know when I start studying/ });
    expect(share).not.toBeChecked();
    expect(screen.getByRole("switch", { name: /Notify me when group members start studying/ })).toBeChecked();
    expect(screen.getByText(/Members of your private study groups will see when you start studying/)).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Study alerts" })).toBeInTheDocument();
    const groups = screen.getByRole("group", { name: "Mute study alerts for a group" });
    expect(within(groups).getByRole("switch", { name: /Mute study alerts for Morning readers/ })).not.toBeChecked();
    expect(within(groups).getByRole("switch", { name: /Mute study alerts for Zion/ })).not.toBeChecked();
  });

  it("turning Share on calls the mutation (and records the prompt as answered)", async () => {
    const s = server();
    render(<StudyAlertPreferences token="tok" />);
    userEvent.click(await screen.findByRole("switch", { name: /Let my private groups know/ }));
    await waitFor(() => expect(mutations()).toEqual([{ share: true, prompted: true }]));
    await waitFor(() => expect(screen.getByRole("switch", { name: /Let my private groups know/ })).toBeChecked());
    expect(s.get().share).toBe(true);
  });

  it("a failed toggle rolls back and shows an error", async () => {
    server(prefs(), { failMutation: true });
    render(<StudyAlertPreferences token="tok" />);
    const receive = await screen.findByRole("switch", { name: /Notify me when group members/ });
    userEvent.click(receive);
    await screen.findByRole("alert");
    expect(screen.getByRole("switch", { name: /Notify me when group members/ })).toBeChecked();
  });

  it("mutes one group at a time and survives a reload (state comes from the server)", async () => {
    const s = server();
    const { unmount } = render(<StudyAlertPreferences token="tok" />);
    userEvent.click(await screen.findByRole("switch", { name: /Mute study alerts for Zion/ }));
    await waitFor(() => expect(mutations()).toEqual([{ channelUrl: "p2", muted: true }]));
    expect(s.get().mutedGroups).toEqual(["p2"]);
    unmount();
    render(<StudyAlertPreferences token="tok" />);
    expect(await screen.findByRole("switch", { name: /Mute study alerts for Zion/ })).toBeChecked();
    expect(screen.getByRole("switch", { name: /Mute study alerts for Morning readers/ })).not.toBeChecked();
  });

  it("hides the group list when the user has no eligible groups", async () => {
    server(prefs({ groups: [] }));
    render(<StudyAlertPreferences token="tok" />);
    await screen.findByRole("switch", { name: /Let my private groups know/ });
    expect(screen.queryByRole("group")).toBeNull();
  });
});

describe("StudyAlertsPrompt (one-time share opt-in)", () => {
  it("shows only for an eligible member with sharing off who has not answered", () => {
    expect(shouldPromptForStudyAlerts(prefs())).toBe(true);
    expect(shouldPromptForStudyAlerts(prefs({ share: true }))).toBe(false);
    expect(shouldPromptForStudyAlerts(prefs({ prompted: true }))).toBe(false);
    expect(shouldPromptForStudyAlerts(prefs({ groups: [] }))).toBe(false);
    expect(shouldPromptForStudyAlerts(null)).toBe(false);
  });

  it('"Yes" turns sharing on, records prompted, and never shows again', async () => {
    const s = server();
    const { unmount } = render(<StudyAlertsPrompt token="tok" userId="u1" />);
    userEvent.click(await screen.findByRole("button", { name: "Yes, share" }));
    expect(screen.queryByRole("region")).toBeNull();
    await waitFor(() => expect(mutations()).toEqual([{ share: true, prompted: true }]));
    expect(s.get()).toMatchObject({ share: true, prompted: true });
    unmount();
    render(<StudyAlertsPrompt token="tok" userId="u1" />);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole("region")).toBeNull();
  });

  it('"Not now" records prompted without sharing; the server flag keeps it hidden elsewhere', async () => {
    const s = server();
    render(<StudyAlertsPrompt token="tok" userId="u2" />);
    const region = await screen.findByRole("region", { name: /Let your study group know/ });
    expect(region).toHaveAccessibleDescription(/Members of your private study groups/);
    userEvent.click(screen.getByRole("button", { name: "Not now" }));
    await waitFor(() => expect(mutations()).toEqual([{ prompted: true }]));
    expect(s.get()).toMatchObject({ share: false, prompted: true });
    // A different browser (no local mirror) still does not show it: the server says prompted.
    localStorage.clear();
    render(<StudyAlertsPrompt token="tok" userId="u2" />);
    await waitFor(() => expect(api.mock.calls.filter(([i]) => i.studyAlertPreferences)).toHaveLength(2));
    expect(screen.queryByRole("region")).toBeNull();
  });

  it("renders nothing when sharing is already on", async () => {
    server(prefs({ share: true }));
    render(<StudyAlertsPrompt token="tok" userId="u3" />);
    await waitFor(() => expect(api).toHaveBeenCalled());
    expect(screen.queryByRole("region")).toBeNull();
  });
});
