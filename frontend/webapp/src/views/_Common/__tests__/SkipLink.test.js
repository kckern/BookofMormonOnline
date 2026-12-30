// UX pack A (spec §5 rows 11-12): skip link + route-change announcement in Main.js.
// Main is rendered with its heavy children stubbed; the app shell semantics
// (first tab stop, <main>, live region, document.title) are what is under test.
import React from "react";
import "@testing-library/jest-dom";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Link } from "react-router-dom";
import Main from "../Main";
import BoMOnlineAPI from "src/models/BoMOnlineAPI";
import { getSingleCacheFromKey } from "../../../models/Cache";

vi.mock("src/models/BoMOnlineAPI", () => ({ __esModule: true, default: vi.fn(), assetUrl: "" }));
vi.mock("../../../models/Cache", async (importOriginal) => ({
  ...(await importOriginal()),
  getSingleCacheFromKey: vi.fn(),
  getCache: vi.fn(async () => ({})),
  setCache: vi.fn(async () => {}),
}));
vi.mock("../Header", () => ({ __esModule: true, default: () => <header><a href="/home">Site home</a></header> }));
vi.mock("../Sidebar", () => ({ __esModule: true, default: () => <aside><a href="/people">People</a></aside> }));
vi.mock("../PopUp", () => ({ __esModule: true, default: () => null }));
vi.mock("../BottomNav", () => ({ BottomMenu: () => null }));
vi.mock("src/views/_Common/ScripturePopup", () => ({ __esModule: true, default: () => null }));
vi.mock("src/contexts/MessengerContext", () => ({
  MessengerProvider: ({ children }) => <>{children}</>,
  useMessenger: () => null,
}));
vi.mock("../sideBarLinks", () => ({ __esModule: true, default: [] }));
vi.mock("src/models/Routes", () => {
  const A = () => <h1>Page A</h1>;
  const B = () => <h1>Page B</h1>;
  return { __esModule: true, default: [{ path: "/", component: A }, { path: "/b", component: B }] };
});

beforeEach(() => {
  BoMOnlineAPI.mockResolvedValue({ tokenSignIn: { tok: { user: null } } });
  getSingleCacheFromKey.mockResolvedValue({});
  localStorage.setItem("token", "tok");
});

async function renderMain(route = "/") {
  const utils = render(
    <MemoryRouter initialEntries={[route]}>
      <Main />
      <Link to="/b">go to b</Link>
    </MemoryRouter>
  );
  await screen.findByRole("heading", { name: "Page A" });
  return utils;
}

describe("app shell landmarks (Main.js)", () => {
  it("renders exactly one <main> landmark containing the routed page", async () => {
    await renderMain();
    const mains = screen.getAllByRole("main");
    expect(mains).toHaveLength(1);
    expect(mains[0]).toContainElement(screen.getByRole("heading", { name: "Page A" }));
  });

  it("the first tab stop is a 'skip to content' link targeting <main>", async () => {
    await renderMain();
    userEvent.tab();
    const first = document.activeElement;
    expect(first.tagName).toBe("A");
    expect(first).toHaveAccessibleName(/skip/i);
    const target = document.querySelector(first.getAttribute("href"));
    expect(target).toBe(screen.getByRole("main"));
  });

  it("<main> is programmatically focusable (tabIndex=-1)", async () => {
    await renderMain();
    expect(screen.getByRole("main")).toHaveAttribute("tabindex", "-1");
  });

  it("a polite live region announces the new view after a route change", async () => {
    await renderMain();
    userEvent.click(screen.getByText("go to b"));
    await screen.findByRole("heading", { name: "Page B" });
    const live = document.querySelector("[aria-live='polite'], [role='status']");
    expect(live).not.toBeNull();
    await waitFor(() => expect(live.textContent.trim()).not.toBe(""));
  });

  it("focus moves to the new view after a route change", async () => {
    await renderMain();
    userEvent.click(screen.getByText("go to b"));
    await screen.findByRole("heading", { name: "Page B" });
    await waitFor(() => expect(screen.getByRole("main").contains(document.activeElement)).toBe(true));
  });
});
