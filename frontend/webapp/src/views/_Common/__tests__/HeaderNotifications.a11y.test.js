// UX pack A (spec §5 row 4): the notification bell + dropdown in Header.js.
import React, { useState } from "react";
import "@testing-library/jest-dom";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import Header from "../Header";
import { expectFocusMovesInside, pressEscape } from "src/test-utils/a11y";

vi.mock("src/models/BoMOnlineAPI", () => ({ __esModule: true, default: vi.fn(), assetUrl: "" }));
vi.mock("models/BoMOnlineAPI", () => ({ __esModule: true, default: vi.fn(), assetUrl: "" }));
vi.mock("models/Utils.js", () => ({ isMobile: () => false, label: (k) => k, tokenImage: () => "" }));
vi.mock("src/components/UserAvatar", () => ({ __esModule: true, default: () => null }));
vi.mock("../Study/StudyGroupBar.js", () => ({ StudyGroupBar: () => null }));
vi.mock("src/views/Home/tiles/_ds/labelOr", () => ({ __esModule: true, default: (k, fb) => fb }));

let current;
const spies = {
  markNotificationRead: vi.fn(), markAllNotificationsRead: vi.fn(), showAllNotifications: vi.fn(),
  setSlug: vi.fn(), openDrawer: vi.fn(),
};
vi.mock("src/contexts/AppControllerContext", () => ({ useAppController: () => current }));

const ITEMS = [
  { id: 1, text: "Ann replied to you", is_read: false, channel_url: "c1", message_id: "m1" },
  { id: 2, text: "Bo reacted", is_read: true, channel_url: "c2" },
];

function Shell({ unreadCount = 1 }) {
  const [isNotificationOpen, setOpen] = useState(false);
  current = {
    states: {
      user: { user: { id: 1 } },
      preferences: {},
      studyGroup: {},
      notification: { isNotificationOpen, unreadCount, items: ITEMS, loading: false, overflow: 0 },
    },
    functions: {
      openNotification: setOpen,
      ...spies,
    },
  };
  return <MemoryRouter><Header isReady /></MemoryRouter>;
}

const bell = () => screen.getByRole("button", { name: /notifications/i });

describe("Header notifications accessibility", () => {
  it("the bell is a named button whose name carries the unread count", () => {
    render(<Shell unreadCount={3} />);
    expect(bell()).toHaveAccessibleName(/notifications.*3/i);
  });

  it("aria-expanded on the bell tracks the panel", () => {
    render(<Shell />);
    expect(bell()).toHaveAttribute("aria-expanded", "false");
    userEvent.click(bell());
    expect(bell()).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("dialog", { name: /notifications/i })).toBeInTheDocument();
  });

  it("every notification is a named button; Enter activates it and closes the panel", () => {
    render(<Shell />);
    userEvent.click(bell());
    const item = within(screen.getByRole("dialog")).getByRole("button", { name: /Ann replied/ });
    item.focus();
    userEvent.type(item, "{enter}", { skipClick: true });
    expect(spies.markNotificationRead).toHaveBeenCalledWith(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("Esc closes the panel", async () => {
    render(<Shell />);
    userEvent.click(bell());
    pressEscape();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("an unread-count change is exposed to assistive tech via the bell's name", () => {
    const { rerender } = render(<Shell unreadCount={0} />);
    expect(bell()).toHaveAccessibleName(/^notifications$/i);
    rerender(<Shell unreadCount={5} />);
    expect(bell()).toHaveAccessibleName(/5/);
  });

  // KNOWN DEFECT: the panel claims role="dialog" but is non-modal and never takes focus (Header.js:228): opening it leaves focus on the bell, so keyboard users must Tab past the whole page to reach it.
  it.fails("focus moves into the panel when it opens", async () => {
    render(<Shell />);
    userEvent.click(bell());
    await expectFocusMovesInside(() => screen.getByRole("dialog"));
  });

  // KNOWN DEFECT: Esc closes the panel (Header.js:208) but does not return focus to the bell; the panel unmounts and focus is lost to <body>.
  it.fails("Esc returns focus to the bell", async () => {
    render(<Shell />);
    userEvent.click(bell());
    await expectFocusMovesInside(() => screen.getByRole("dialog")); // else "returns" is vacuous
    pressEscape();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(bell());
  });

  // KNOWN DEFECT: the unread badge is aria-hidden and the bell has no aria-live region (Header.js:190), so a count that rises while the page is open is never announced.
  it.fails("a live region announces changes in unread count", () => {
    const { container } = render(<Shell unreadCount={2} />);
    expect(container.querySelector("[aria-live='polite'], [role='status']")).not.toBeNull();
  });
});
