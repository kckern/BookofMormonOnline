import "@testing-library/jest-dom";
import React from "react";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("src/models/featureFlags", () => ({ isMessengerEnabled: vi.fn(() => true), SHOW_COMMUNITY_FEED: false }));
vi.mock("src/models/Utils", () => ({ label: (k) => k }));

import { isMessengerEnabled } from "src/models/featureFlags";
import HomeTabs, { activeTabFor } from "../HomeTabs";

const renderAt = (path) =>
  render(<MemoryRouter initialEntries={[path]}><HomeTabs /></MemoryRouter>);

describe("HomeTabs", () => {
  beforeEach(() => { isMessengerEnabled.mockReturnValue(true); });

  test("shows all three tabs when messenger on", () => {
    renderAt("/home");
    expect(screen.getByText("Discover")).toBeInTheDocument();
    expect(screen.getByText("menu_community")).toBeInTheDocument();
    expect(screen.getByText("user")).toBeInTheDocument();
  });

  test("hides Community tab when messenger off", () => {
    isMessengerEnabled.mockReturnValue(false);
    renderAt("/home");
    expect(screen.queryByText("menu_community")).not.toBeInTheDocument();
    expect(screen.getByText("Discover")).toBeInTheDocument();
    expect(screen.getByText("user")).toBeInTheDocument();
  });

  test("with the community feed flag on and messenger off, links Discussions to /home/feed", async () => {
    vi.resetModules();
    vi.doMock("src/models/featureFlags", () => ({ isMessengerEnabled: () => false, SHOW_COMMUNITY_FEED: true }));
    const { default: Tabs } = await import("../HomeTabs");
    const { MemoryRouter } = await import("react-router-dom");
    render(<MemoryRouter initialEntries={["/home"]}><Tabs /></MemoryRouter>);
    expect(screen.getByText("Discussions").closest("a")).toHaveAttribute("href", "/home/feed");
    vi.doUnmock("src/models/featureFlags");
  });

  test("marks the active tab from the URL", () => {
    renderAt("/home/community");
    expect(screen.getByText("menu_community").closest("a")).toHaveClass("active");
    expect(screen.getByText("Discover").closest("a")).not.toHaveClass("active");
  });

  test("Explore is active on bare /home", () => {
    renderAt("/home");
    expect(screen.getByText("Discover").closest("a")).toHaveClass("active");
  });
});

describe("activeTabFor", () => {
  test("deep user path → user", () => expect(activeTabFor("/home/user/history")).toBe("user"));
  test("deep community path → community", () => expect(activeTabFor("/home/community/abc/5")).toBe("community"));
  test("unlisted feed path → community", () => expect(activeTabFor("/home/feed/abc/5")).toBe("community"));
  test("bare /home → explore", () => expect(activeTabFor("/home")).toBe("explore"));
});
