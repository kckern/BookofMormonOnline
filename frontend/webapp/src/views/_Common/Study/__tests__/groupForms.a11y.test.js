// Create-group and edit-group forms: every field has a programmatic name, so
// a screen reader announces "Group name, edit text" instead of "edit text".
import "@testing-library/jest-dom";
import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { vi } from "vitest";
import { makeAppController, withAppController } from "src/test-utils/ux";

const messenger = {
  fetchGroupOperators: vi.fn(() => Promise.resolve([])),
  fetchBannedMembers: vi.fn(() => Promise.resolve([])),
};
vi.mock("src/contexts/MessengerContext", () => ({ useMessenger: () => messenger }));
vi.mock("src/models/BoMOnlineAPI", () => ({
  default: vi.fn(() => Promise.resolve({ requestedUsers: [] })),
  assetUrl: "https://media.example",
}));

import { NewStudyGroup } from "../StudyGroupSelect";
import StudyGroupAdmin from "../StudyGroupAdmin";
import BoMOnlineAPI from "src/models/BoMOnlineAPI";

const dict = {
  new_study_group_name: "Group name",
  new_study_group_description: "Description",
  new_study_group_icon: "Group icon",
  new_study_group_type: "Group type",
  optional: "optional",
  who_group_for: "Who is this group for?",
  group_type_solo: "Solo",
  group_type_private: "Private",
  group_type_public: "Public",
  group_type_open: "Open",
  group_name: "Name of the group",
  group_description: "About the group",
  members_can_invite_others: "Members can invite others",
  edit_group_profile: "Edit group profile",
  manage_group_members: "Manage members",
  create_new_study_group: "Create group",
};

const activeGroup = {
  url: "abc",
  name: "Alma readers",
  description: "We read Alma",
  coverUrl: null,
  myRole: "member",
  members: [],
  metadata: {},
  data: "{}",
};

const mount = (ui) =>
  render(
    <MemoryRouter>
      {withAppController(
        ui,
        makeAppController({
          states: {
            user: { user: null, token: "t", social: { user_id: "u1" } },
            preferences: {},
            popUp: { type: null },
            studyGroup: { activeGroup },
          },
        }),
      )}
    </MemoryRouter>,
  );

beforeEach(() => {
  global.dictionary = dict;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("Create-group form", () => {
  it("the name and description fields resolve by their visible headings", () => {
    mount(<NewStudyGroup />);
    const name = screen.getByLabelText("Group name");
    expect(name).toHaveAttribute("name", "groupName");
    const desc = screen.getByLabelText(/Description/);
    expect(desc.tagName).toBe("TEXTAREA");
  });

  it("the group-type radios are a named radiogroup and each radio is named", () => {
    mount(<NewStudyGroup />);
    expect(screen.getByRole("radiogroup", { name: "Group type" })).toBeInTheDocument();
    for (const t of ["Solo", "Private", "Public", "Open"]) {
      expect(screen.getByRole("radio", { name: new RegExp(t) })).toBeInTheDocument();
    }
  });

  it("decorative type icons are hidden from assistive tech (alt=\"\")", () => {
    const { container } = mount(<NewStudyGroup />);
    for (const img of container.querySelectorAll(".groupPrivacy img")) {
      expect(img).toHaveAttribute("alt", "");
    }
  });
});

describe("Edit-group (admin) form", () => {
  it("renders no cards when the response omits empty requests", async () => {
    BoMOnlineAPI.mockResolvedValueOnce({ requestedUsers: [undefined] })
    await act(async () => { mount(<StudyGroupAdmin />) })
    expect(document.querySelector(".membershipRequests")).toBeNull()
  })

  it("locks both decisions until completion and allows retry after rejection", async () => {
    let reject
    const pending = new Promise((_, fail) => { reject = fail })
    BoMOnlineAPI.mockClear()
      .mockResolvedValueOnce({ requestedUsers: [{ user_id: "reader", nickname: "Reader" }] })
      .mockReturnValueOnce(pending)
      .mockResolvedValueOnce({ processRequest: [true] })
    mount(<StudyGroupAdmin />)
    const approve = await screen.findByRole("button", { name: "approve" })
    const deny = screen.getByRole("button", { name: "deny" })
    fireEvent.click(approve)
    expect(approve).toBeDisabled()
    expect(deny).toBeDisabled()
    fireEvent.click(deny)
    expect(BoMOnlineAPI).toHaveBeenCalledTimes(2)
    reject(new Error("synthetic network failure"))
    await waitFor(() => expect(deny).toBeEnabled())
    expect(approve).toBeEnabled()
    fireEvent.click(deny)
    await waitFor(() => expect(deny).not.toBeInTheDocument())
  })

  it("name and description resolve by label, not placeholder", () => {
    mount(<StudyGroupAdmin />);
    expect(screen.getByLabelText("Name of the group")).toHaveValue("Alma readers");
    expect(screen.getByLabelText("About the group")).toHaveValue("We read Alma");
    expect(screen.getByLabelText("Members can invite others")).toBeInTheDocument();
  });

  it("the input-group addon icons are decorative (alt=\"\")", () => {
    const { container } = mount(<StudyGroupAdmin />);
    const addons = container.querySelectorAll(".input-group-text img");
    expect(addons.length).toBe(2);
    for (const img of addons) expect(img).toHaveAttribute("alt", "");
  });
});
