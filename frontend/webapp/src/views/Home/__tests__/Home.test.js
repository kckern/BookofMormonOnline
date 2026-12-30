import "@testing-library/jest-dom";
import React from "react";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation, Routes, Route } from "react-router-dom";

vi.mock("../Sampler", () => ({ default: () => <div>SAMPLER</div> }));
vi.mock("../Community", () => ({ default: () => <div>COMMUNITY</div> }));
vi.mock("../../User/User", () => ({ default: () => <div>USER</div> }));
// Stubbed like its siblings: it renders messages via models/messageRendering,
// whose scripture-guide chain needs the real Utils this file mocks away.
vi.mock("../../User/PublicBotProfile", () => ({ default: () => <div>BOT</div> }));
vi.mock("../HomeTabs", () => ({
  __esModule: true,
  default: () => <div>TABS</div>,
  activeTabFor: (p) =>
    /^\/home\/user/.test(p) ? "user" : /^\/home\/community/.test(p) ? "community" : "explore",
}));
vi.mock("src/models/featureFlags", () => ({ isMessengerEnabled: vi.fn(() => true), SHOW_COMMUNITY_FEED: false }));
vi.mock("src/models/Utils", () => ({ isMobile: vi.fn(() => false), label: (k) => k }));

import { isMessengerEnabled } from "src/models/featureFlags";
import { isMobile } from "src/models/Utils";
import Home from "../Home";

// v7 dropped the `render` prop, so the location probe is a component that reads
// useLocation directly. It needs no <Route> — it just has to sit inside the
// Router.
function LocationProbe({ onChange }) {
  const l = useLocation();
  onChange(l);
  return null;
}

const renderAt = (path) => {
  let location;
  const view = render(
    <MemoryRouter initialEntries={[path]}>
      {/* Home must be mounted UNDER /home/* : its inner <Routes> are relative
          now, because a descendant Routes in v7 matches the remaining path. */}
      <Routes>
        <Route path="/home/*" element={<Home />} />
      </Routes>
      <LocationProbe onChange={(l) => { location = l; }} />
    </MemoryRouter>
  );
  return { view, getLocation: () => location };
};

beforeEach(() => {
  isMessengerEnabled.mockReturnValue(true);
  isMobile.mockReturnValue(false);
});

// Community / User / PublicBotProfile are lazy chunks inside Home (so "/" does
// not download them), hence findByText for those views.
describe("Home shell routing", () => {
  test("/home renders Sampler", () => {
    renderAt("/home");
    expect(screen.getByText("SAMPLER")).toBeInTheDocument();
  });
  test("/home/community renders Community", async () => {
    renderAt("/home/community");
    expect(await screen.findByText("COMMUNITY")).toBeInTheDocument();
  });
  test("/home/community/:channelId renders Community", async () => {
    renderAt("/home/community/abc123");
    expect(await screen.findByText("COMMUNITY")).toBeInTheDocument();
  });
  test("/home/community/:channelId/:messageId renders Community", async () => {
    renderAt("/home/community/chan/456");
    expect(await screen.findByText("COMMUNITY")).toBeInTheDocument();
  });
  test("/home/feed renders the unlisted Community without a tab link", async () => {
    isMessengerEnabled.mockReturnValue(false);
    renderAt("/home/feed");
    expect(await screen.findByText("COMMUNITY")).toBeInTheDocument();
    expect(screen.queryByText("TABS")).not.toBeInTheDocument();
    expect(document.querySelector('meta[name="robots"]')).toHaveAttribute("content", "noindex,nofollow,noarchive");
  });
  test("/home/user renders User", async () => {
    renderAt("/home/user");
    expect(await screen.findByText("USER")).toBeInTheDocument();
  });
  test("/home/user/history renders User", async () => {
    renderAt("/home/user/history");
    expect(await screen.findByText("USER")).toBeInTheDocument();
  });
  test("legacy /home/:channelId redirects to /home/community/:channelId", () => {
    const { getLocation } = renderAt("/home/xyz789");
    expect(getLocation().pathname).toBe("/home/community/xyz789");
  });
});

describe("Home shell tab bar visibility", () => {
  test("renders tab bar on desktop", () => {
    renderAt("/home");
    expect(screen.getByText("TABS")).toBeInTheDocument();
  });
  test("hides tab bar on mobile", () => {
    isMobile.mockReturnValue(true);
    renderAt("/home");
    expect(screen.queryByText("TABS")).not.toBeInTheDocument();
    expect(screen.getByText("SAMPLER")).toBeInTheDocument();
  });
});

describe("Home shell messenger gate", () => {
  test("/home/community redirects to /home when messenger off", () => {
    isMessengerEnabled.mockReturnValue(false);
    const { getLocation } = renderAt("/home/community");
    expect(getLocation().pathname).toBe("/home");
    expect(screen.getByText("SAMPLER")).toBeInTheDocument();
  });
  test("deep /home/community/:channelId redirects to /home when messenger off", () => {
    isMessengerEnabled.mockReturnValue(false);
    const { getLocation } = renderAt("/home/community/abc");
    expect(getLocation().pathname).toBe("/home");
  });
});

// The noindex effect's cleanup is the half that fails silently: if it removed
// the tag unconditionally, leaving /home/feed would strip a robots tag another
// view had set. ac6a8fe6 dropped this effect entirely and nothing caught it,
// so both directions are pinned here.
describe("/home/feed noindex", () => {
  afterEach(() => {
    document.querySelectorAll('meta[name="robots"]').forEach((m) => m.remove());
  });

  test("an indexable route adds no robots tag", () => {
    renderAt("/home");
    expect(document.querySelector('meta[name="robots"]')).toBeNull();
  });

  test("leaving /home/feed removes a tag the effect created", () => {
    const { view } = renderAt("/home/feed");
    expect(document.querySelector('meta[name="robots"]')).toHaveAttribute(
      "content", "noindex,nofollow,noarchive"
    );
    view.unmount();
    expect(document.querySelector('meta[name="robots"]')).toBeNull();
  });

  test("leaving /home/feed restores a tag that was already there", () => {
    const existing = document.createElement("meta");
    existing.setAttribute("name", "robots");
    existing.setAttribute("content", "index,follow");
    document.head.appendChild(existing);

    const { view } = renderAt("/home/feed");
    expect(document.querySelector('meta[name="robots"]')).toHaveAttribute(
      "content", "noindex,nofollow,noarchive"
    );
    view.unmount();
    expect(document.querySelector('meta[name="robots"]')).toHaveAttribute(
      "content", "index,follow"
    );
  });
});
