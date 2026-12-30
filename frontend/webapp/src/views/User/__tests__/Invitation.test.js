import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { AppControllerProvider } from "src/contexts/AppControllerContext";
import { MessengerContext } from "src/contexts/MessengerContext";
import BoMOnlineAPI from "src/models/BoMOnlineAPI";
import MessengerController from "src/models/MessengerController";
import Invitation from "../Invitation";

vi.mock("src/models/BoMOnlineAPI", () => ({ default: vi.fn(), assetUrl: "" }));
vi.mock("src/models/Utils", () => ({ label: key => key, testJSON: () => null }));
vi.mock("../SignIn", () => ({ default: () => null }));
vi.mock("../SignUp.js", () => ({ SignUp: () => null }));
vi.mock("../SocialSignIn", () => ({ default: () => null }));

async function startAcceptance(type, delay) {
  const pending = Promise.withResolvers();
  const group = { url: "first", myMemberState: "joined" };
  const actions = {
    setStudyGroups: vi.fn(), setActiveStudyGroup: vi.fn(), setStudyMode: vi.fn(),
    openGroupList: vi.fn(), openDrawer: vi.fn(),
  };
  const accepted = { messengerAcceptInvitation: true, joinGroup: { isSuccess: true, channel: group.url } };
  const enrollment = delay === "enrollment" ? pending.promise : Promise.resolve(accepted);
  BoMOnlineAPI.mockImplementation(({ loadGroupsFromHash: hash }) => hash ? Promise.resolve({
    loadGroupsFromHash: { [hash]: { channel_url: hash, name: hash, custom_type: type } },
  }) : enrollment);
  const controller = {
    userId: "reader", appController: { functions: actions },
    acceptInvitation: vi.fn(() => enrollment),
    getStudyGroups: vi.fn(() => delay === "selection" ? pending.promise : Promise.resolve([group])),
    selectJoinedGroup: MessengerController.prototype.selectJoinedGroup,
  };
  const router = {};
  function Probe() {
    router.location = useLocation();
    router.navigate = useNavigate();
    return null;
  }
  const tree = messenger => (
    <AppControllerProvider appController={{
      states: { user: { user: messenger?.userId, token: messenger?.userId } },
      functions: actions, messenger,
    }}>
      <MessengerContext.Provider value={messenger}>
        <MemoryRouter initialEntries={["/invite/first"]}>
          <Probe />
          <Routes>
            <Route path="/invite/:hash" element={<Invitation />} />
            <Route path="*" element={<div>Destination</div>} />
          </Routes>
        </MemoryRouter>
      </MessengerContext.Provider>
    </AppControllerProvider>
  );
  const { rerender } = render(tree(controller));
  const button = await screen.findByRole("button", { name: "accept_invite" });
  await act(async () => { fireEvent.click(button); });
  expect(button.disabled).toBe(true);
  if (delay === "selection") expect(controller.getStudyGroups).toHaveBeenCalledOnce();
  return {
    router, actions, controller,
    changeSession: messenger => rerender(tree(messenger)),
    finish: () => act(async () => pending.resolve(delay === "selection" ? [group] : accepted)),
  };
}

test.each([
  ["open", "enrollment", "/lehites"],
  ["private", "selection", "/home/user"],
  ["private", "enrollment", "/invite/second"],
])("ignores delayed %s %s after leaving for %s", async (type, delay, path) => {
  const { router, actions, controller, finish } = await startAcceptance(type, delay);
  await act(async () => router.navigate(path));
  await finish();
  expect(router.location.pathname).toBe(path);
  if (delay === "enrollment") expect(controller.getStudyGroups).not.toHaveBeenCalled();
  for (const action of Object.values(actions)) expect(action).not.toHaveBeenCalled();
});

test.each([
  ["sign-out", null, "enrollment"],
  ["sign-out", null, "selection"],
  ["account switch", "other", "enrollment"],
  ["account switch", "other", "selection"],
  ["controller replacement", "reader", "selection"],
])("drops a previous session on %s (%s) during %s", async (_, nextUser, delay) => {
  const { router, actions, controller, changeSession, finish } = await startAcceptance("private", delay);
  changeSession(nextUser ? { ...controller, userId: nextUser } : null);
  await finish();
  if (delay === "enrollment") expect(controller.getStudyGroups).not.toHaveBeenCalled();
  for (const action of Object.values(actions)) expect(action).not.toHaveBeenCalled();
  expect(router.location.pathname).toBe("/invite/first");
  expect(screen.getByRole("button", { name: "accept_invite" }).disabled).toBe(false);
});

test("a current private acceptance selects the joined group and replaces the invite", async () => {
  const { router, actions, finish } = await startAcceptance("private", "selection");
  await finish();
  expect(actions.setActiveStudyGroup).toHaveBeenCalledWith({ url: "first", myMemberState: "joined" });
  expect(router.location.pathname).toBe("/group/first");
});
