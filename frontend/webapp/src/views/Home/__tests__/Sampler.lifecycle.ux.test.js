import React from "react";
import { render, act } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { vi } from "vitest";
import { AppControllerProvider } from "src/contexts/AppControllerContext";
import { deferred } from "src/test-utils/ux";
import Sampler from "../Sampler";

vi.mock("src/models/BoMOnlineAPI", () => ({
  __esModule: true,
  default: vi.fn(),
  assetUrl: "https://media.test",
  ApiBaseUrl: "http://localhost:5005",
}));
import BoMOnlineAPI from "src/models/BoMOnlineAPI";

const app = { states: { user: { token: null, user: null }, studyGroup: { groupList: [] } }, functions: {} };
const tree = (strict) => {
  const el = (
    <AppControllerProvider appController={app}>
      <MemoryRouter><Sampler /></MemoryRouter>
    </AppControllerProvider>
  );
  return strict ? <React.StrictMode>{el}</React.StrictMode> : el;
};

const resampleBalance = (add, remove) => {
  const count = (spy) => spy.mock.calls.filter((c) => c[0] === "home:resample").length;
  return count(add) - count(remove);
};

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("Home sampler lifecycle (async safety, StrictMode)", () => {
  it("StrictMode: the home:resample window listener is balanced after mount and removed on unmount", async () => {
    BoMOnlineAPI.mockReturnValue(deferred().promise);
    const add = vi.spyOn(window, "addEventListener");
    const remove = vi.spyOn(window, "removeEventListener");
    const { unmount } = render(tree(true));
    await act(async () => {});
    expect(resampleBalance(add, remove)).toBe(1); // exactly one live listener, not two
    unmount();
    expect(resampleBalance(add, remove)).toBe(0);
  });

  it("a rejected first fetch does not crash the page (unhandled errors contained)", async () => {
    BoMOnlineAPI.mockRejectedValue(new Error("offline"));
    const { container } = render(tree(false));
    await act(async () => {});
    expect(container).toBeTruthy();
  });

  it("unmounting before the response arrives raises no unmounted-update warning", async () => {
    const d = deferred();
    BoMOnlineAPI.mockReturnValue(d.promise);
    const { unmount } = render(tree(false));
    unmount();
    await act(async () => d.resolve({ homesampler: [{ seed: 1, people: [], places: [] }] }));
    expect(console.error.mock.calls.some((c) => /unmounted|not wrapped in act/i.test(String(c[0])))).toBe(false);
  });
});
