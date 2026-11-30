import React from "react";
import { screen, act } from "@testing-library/react";
import "@testing-library/jest-dom";
import { vi } from "vitest";
import { rejectedThenable, deferred, renderStrict, makeAppController, withAppController } from "src/test-utils/ux";

vi.mock("src/models/BoMOnlineAPI", () => ({ default: vi.fn(), assetUrl: "https://media.example" }));
import BoMOnlineAPI from "src/models/BoMOnlineAPI";
import Places from "../Places";

const place = (slug, name) => ({ slug, name, info: "x", location: "Z", occupants: "N", type: "C" });
const mount = () => renderStrict(withAppController(<Places />, makeAppController()));

beforeEach(() => {
  global.dictionary = { title_places: "Places" };
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("Places list: loading / empty / error", () => {
  it("shows a loading indicator while pending", () => {
    BoMOnlineAPI.mockReturnValue(deferred().promise);
    mount();
    expect(screen.getByRole("img", { name: /loading/i })).toBeInTheDocument();
  });

  it("renders links once resolved", async () => {
    BoMOnlineAPI.mockResolvedValue({ placeList: [place("zarahemla", "Zarahemla")] });
    mount();
    expect(await screen.findByRole("link", { name: /Zarahemla/ })).toHaveAttribute("href", "/places/zarahemla");
  });

  // KNOWN DEFECT: views/Places/Places.js:152 renders an empty Masonry for [] (no empty state).
  it.fails("empty result renders explicit empty-state copy", async () => {
    BoMOnlineAPI.mockResolvedValue({ placeList: [] });
    const { container } = mount();
    await act(async () => {});
    expect(container.querySelector(".PlaceList").textContent.trim()).not.toBe("");
  });

  // KNOWN DEFECT: Places.js:58 `.then` without `.catch`; rejection = endless spinner, no retry.
  it.fails("rejected fetch shows an error notice with a retry button", async () => {
    BoMOnlineAPI.mockReturnValue(rejectedThenable());
    mount();
    await act(async () => {});
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /retry|try again/i })).toBeInTheDocument();
  });

  // KNOWN DEFECT: Places.js:57-60 fetch-in-render (see People.js:66) => duplicate requests.
  it.fails("issues a single fetch for one mount, even under StrictMode", async () => {
    BoMOnlineAPI.mockResolvedValue({ placeList: [place("zarahemla", "Zarahemla")] });
    mount();
    await screen.findByRole("link", { name: /Zarahemla/ });
    expect(BoMOnlineAPI).toHaveBeenCalledTimes(1);
  });
});
