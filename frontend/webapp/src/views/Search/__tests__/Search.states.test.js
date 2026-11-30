import React from "react";
import { render, screen, act } from "@testing-library/react";
import { MemoryRouter, Routes, Route, Link } from "react-router-dom";
import "@testing-library/jest-dom";
import { vi } from "vitest";
import { deferred, rejectedThenable } from "src/test-utils/ux";

vi.mock("src/models/BoMOnlineAPI", () => ({ default: vi.fn(), assetUrl: "https://media.example" }));
vi.mock("react-toastify", () => ({ toast: { warning: vi.fn() } }));
import BoMOnlineAPI from "src/models/BoMOnlineAPI";
import Search from "../Search";

const mount = (route = "/search/faith") =>
  render(
    <React.StrictMode>
      <MemoryRouter initialEntries={[route]}>
        <Link to="/search/hope">go-hope</Link>
        <Routes>
          <Route path="/search/:value" element={<Search />} />
        </Routes>
      </MemoryRouter>
    </React.StrictMode>,
  );

const noResults = { searchAll: { verses: [], verseTotal: 0 } };

beforeEach(() => {
  global.dictionary = { no_results_for_x: "No results for $1", search: "Search" };
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("Search: loading / empty / error / async safety", () => {
  it("shows the loader while the query is pending", () => {
    BoMOnlineAPI.mockReturnValue(deferred().promise);
    mount();
    expect(screen.getByRole("img", { name: /loading/i })).toBeInTheDocument();
  });

  it("empty result names the query and offers a labelled search box (next action)", async () => {
    BoMOnlineAPI.mockResolvedValue(noResults);
    mount();
    expect(await screen.findByText(/No results for/)).toHaveTextContent("faith");
    expect(screen.getByRole("textbox", { name: /search/i })).toBeInTheDocument();
  });

  it("unmounting before the response resolves does not warn or throw", async () => {
    const d = deferred();
    BoMOnlineAPI.mockReturnValue(d.promise);
    const { unmount } = mount();
    unmount();
    await act(async () => d.resolve(noResults));
    expect(console.error.mock.calls.some((c) => /unmounted|not wrapped in act/i.test(String(c[0])))).toBe(false);
  });

  // KNOWN DEFECT: views/Search/Search.js:90 effect `BoMOnlineAPI(...).then(setContent)` has no
  // cancelled flag, so a slow earlier query overwrites the results of the newer one.
  it.fails("a stale response for an earlier query does not overwrite the newer results", async () => {
    const first = deferred();
    const second = deferred();
    BoMOnlineAPI.mockReturnValueOnce(first.promise).mockReturnValue(second.promise);
    mount("/search/faith");
    await act(async () => {});
    await act(async () => screen.getByText("go-hope").click());
    await act(async () => second.resolve(noResults));
    await act(async () => first.resolve(noResults)); // late arrival of the OLD query
    expect(screen.getByText(/No results for/)).toHaveTextContent("hope");
  });

  // KNOWN DEFECT: Search.js:90 `.then` with no `.catch`; a rejected request leaves the loader
  // up forever (unhandled rejection) with no error notice or retry.
  it.fails("a rejected request shows an error notice with retry", async () => {
    BoMOnlineAPI.mockReturnValue(rejectedThenable());
    mount();
    await act(async () => {});
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /retry|try again/i })).toBeInTheDocument();
  });

  // KNOWN DEFECT: Search.js:~97 treats the 45 s timeout (`{error}` -> no `searchAll`) as
  // "No results for X", telling the user their search found nothing when the request failed.
  it.fails("a timed-out request is reported as an error, not as 'no results'", async () => {
    BoMOnlineAPI.mockResolvedValue({ error: { data: null } });
    mount();
    await act(async () => {});
    expect(screen.queryByText(/No results for/)).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });
});
