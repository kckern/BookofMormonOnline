// Study-group "started studying" items in the bell (spec 2026-11-30 §5.2-5.3):
// single + folded copy, live same-day fold in place (no new item, no badge bump),
// and a click opens the group.
import React, { useState } from "react";
import "@testing-library/jest-dom";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import Header from "../Header";
import { foldIncomingNotification } from "src/models/notificationFold";

vi.mock("src/models/BoMOnlineAPI", () => ({ __esModule: true, default: vi.fn(), assetUrl: "" }));
vi.mock("models/BoMOnlineAPI", () => ({ __esModule: true, default: vi.fn(), assetUrl: "" }));
const mobile = vi.hoisted(() => vi.fn(() => false));
vi.mock("models/Utils.js", () => ({ isMobile: mobile, label: (k) => k, tokenImage: () => "" }));
vi.mock("src/components/UserAvatar", () => ({ __esModule: true, default: () => null }));
vi.mock("../Study/StudyGroupBar.js", () => ({ StudyGroupBar: () => null }));
vi.mock("src/views/Home/tiles/_ds/labelOr", () => ({ __esModule: true, default: (k, fb) => fb }));

const DAY = Date.UTC(2026, 10, 30, 12);
const ann = {
  id: "study:ann:2026-11-30", type: "study", channel_url: "grp-1", message_id: null, created_at: DAY,
  actor: { user_id: "ann", nickname: "Ann" }, text: "Ann started studying Alma 32", is_read: false,
};
const bo = { ...ann, id: "study:bo:2026-11-30", actor: { user_id: "bo", nickname: "Bo" }, text: "Bo started studying Alma 33", created_at: DAY + 60_000 };

let current;
const spies = { markNotificationRead: vi.fn(), markAllNotificationsRead: vi.fn(), showAllNotifications: vi.fn(), openDrawer: vi.fn() };
vi.mock("src/contexts/AppControllerContext", () => ({ useAppController: () => current }));

function Destination() {
  return <output>{useLocation().pathname}</output>;
}

function Shell({ items, unreadCount }) {
  const [isNotificationOpen, setOpen] = useState(true);
  current = {
    states: {
      user: { user: { id: 1 } }, preferences: {}, studyGroup: {},
      notification: { isNotificationOpen, unreadCount, items, loading: false, overflow: 0 },
    },
    functions: { openNotification: setOpen, ...spies },
  };
  return <MemoryRouter><Header isReady /><Destination /></MemoryRouter>;
}
const panel = () => screen.getByRole("dialog", { name: /notifications/i });

describe("study items in the bell", () => {
  beforeEach(() => Object.values(spies).forEach((s) => s.mockClear()));

  it("shows the single-item copy", () => {
    render(<Shell items={[ann]} unreadCount={1} />);
    expect(within(panel()).getByRole("button", { name: "Ann started studying Alma 32" })).toBeInTheDocument();
  });

  it("a live second same-day event folds in place: one item, folded copy, badge unchanged", () => {
    const first = foldIncomingNotification([], ann);
    const { rerender } = render(<Shell items={first.items} unreadCount={first.unreadDelta} />);
    const second = foldIncomingNotification(first.items, bo);
    rerender(<Shell items={second.items} unreadCount={first.unreadDelta + second.unreadDelta} />);
    const items = within(panel()).getAllByRole("listitem");
    expect(items).toHaveLength(1);
    expect(within(panel()).getByRole("button", { name: "Bo and 1 other started studying today" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^notifications \(1 unread\)$/i })).toBeInTheDocument();
  });

  it("opens the newest authorized target from the mobile bell outside the profile link", () => {
    mobile.mockReturnValueOnce(true);
    const folded = foldIncomingNotification([ann], { ...bo, channel_url: "grp-2" });
    expect(folded.items).toHaveLength(1);
    expect(folded.unreadDelta).toBe(0);
    render(<Shell items={folded.items} unreadCount={1} />);
    const item = within(panel()).getByRole("button", { name: /Bo and 1 other/ });
    expect(item.closest("a")).toBeNull();
    userEvent.click(item);
    expect(screen.getByRole("status")).toHaveTextContent("/group/grp-2");
  });

  it("clicking a study item marks it read and opens the group", () => {
    render(<Shell items={[ann]} unreadCount={1} />);
    userEvent.click(within(panel()).getByRole("button", { name: /Ann started studying/ }));
    expect(spies.markNotificationRead).toHaveBeenCalledWith("study:ann:2026-11-30");
    expect(screen.getByRole("status")).toHaveTextContent("/group/grp-1");
  });
});
