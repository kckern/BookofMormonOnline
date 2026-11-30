import React from "react";
import { screen, waitFor, act } from "@testing-library/react";
import "@testing-library/jest-dom";
import { vi } from "vitest";
import { rejectedThenable, deferred, renderStrict, makeAppController, withAppController } from "src/test-utils/ux";

vi.mock("src/models/BoMOnlineAPI", () => ({
  default: vi.fn(),
  assetUrl: "https://media.example",
}));
import BoMOnlineAPI from "src/models/BoMOnlineAPI";
import People from "../People";

const person = (slug, name) => ({ slug, name, title: "A title", unit: "I", identification: "N", classification: "P" });
const mount = (opts) => renderStrict(withAppController(<People />, makeAppController()), opts);

beforeEach(() => {
  global.dictionary = { title_people: "People", loading: "Loading" };
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("People list: loading / empty / error / StrictMode", () => {
  it("shows a loading indicator while the list is pending", () => {
    BoMOnlineAPI.mockReturnValue(deferred().promise);
    mount();
    expect(screen.getByRole("img", { name: /loading/i })).toBeInTheDocument();
    expect(screen.getByText("People")).toBeInTheDocument();
  });

  it("renders a card link per person once resolved, and drops the loader", async () => {
    BoMOnlineAPI.mockResolvedValue({ personList: [person("nephi", "Nephi")] });
    mount();
    expect(await screen.findByRole("link", { name: /Nephi/ })).toHaveAttribute("href", "/people/nephi");
    expect(screen.queryByRole("img", { name: /loading/i })).not.toBeInTheDocument();
  });

  // KNOWN DEFECT: views/People/People.js:148 renders an empty Masonry for [] (no empty state).
  it.fails("empty result renders explicit empty-state copy (known defect: blank grid)", async () => {
    BoMOnlineAPI.mockResolvedValue({ personList: [] });
    const { container } = mount();
    await waitFor(() => expect(BoMOnlineAPI).toHaveBeenCalled());
    await act(async () => {});
    expect(container.querySelector(".peopleList").textContent.trim()).not.toBe("");
  });

  // KNOWN DEFECT: People.js:66 `.then(...)` has no .catch; a rejected fetch is an unhandled
  // rejection and the spinner stays forever, with no error notice or retry.
  it.fails("rejected fetch shows an error notice with a retry button", async () => {
    BoMOnlineAPI.mockReturnValue(rejectedThenable());
    mount();
    await act(async () => {});
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /retry|try again/i })).toBeInTheDocument();
  });

  // KNOWN DEFECT: People.js:66-68 does `setPersonList(result.personList)`; the 45 s timeout path
  // resolves `{ error }` (BoMOnlineAPI.js), so the list is never set and the spinner spins forever.
  it.fails("timeout ({error}) shows an error notice instead of an endless spinner", async () => {
    BoMOnlineAPI.mockResolvedValue({ error: { data: null } });
    mount();
    await act(async () => {});
    expect(screen.queryByRole("img", { name: /loading/i })).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });

  // KNOWN DEFECT: People.js:66 fetches in the render body (`if (!peopleList) BoMOnlineAPI(...)`),
  // so every re-render while pending issues another request (StrictMode doubles render too).
  it.fails("issues a single fetch for one mount, even under StrictMode", async () => {
    BoMOnlineAPI.mockResolvedValue({ personList: [person("nephi", "Nephi")] });
    mount();
    await screen.findByRole("link", { name: /Nephi/ });
    expect(BoMOnlineAPI).toHaveBeenCalledTimes(1);
  });

  it("unmounting before the response arrives does not throw or warn", async () => {
    const d = deferred();
    BoMOnlineAPI.mockReturnValue(d.promise);
    const { unmount } = mount();
    unmount();
    await act(async () => {
      d.resolve({ personList: [person("nephi", "Nephi")] });
    });
    const warned = console.error.mock.calls.some((c) => /unmounted|not wrapped in act/i.test(String(c[0])));
    expect(warned).toBe(false);
  });
});
