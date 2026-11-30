// UX pack A (spec §5 row 5): Theater transport (play/pause) + playback settings panel.
import React from "react";
import "@testing-library/jest-dom";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TheaterProgressBar } from "../Theater";
import { expectFocusMovesInside, pressEscape } from "src/test-utils/a11y";

vi.mock("src/models/Utils", () => ({
  label: (k) => k, determineLanguage: () => "en", flattenDescription: (x) => x, playSound: () => {},
  isMobile: () => false,
}));
vi.mock("src/models/BoMOnlineAPI", () => ({ __esModule: true, default: vi.fn(), assetUrl: "" }));
vi.mock("src/contexts/AppControllerContext", () => ({ useAppController: () => ({ states: {}, functions: {} }) }));
vi.mock("can-autoplay", () => ({ __esModule: true, default: vi.fn() }));
vi.mock("react-audio-player", () => ({ __esModule: true, default: () => null }));
vi.mock("react-tooltip", () => ({ __esModule: true, default: () => null }));

let ctl;
vi.mock("src/contexts/TheaterContext", () => ({
  TheaterProvider: ({ children }) => children,
  TheaterContext: React.createContext(null),
  useTheater: () => ctl,
}));

function makeCtl(over = {}) {
  return {
    currentDuration: 100, isPlaying: false, playbackRate: 1, playbackVolume: 1, playbackMusicVolume: 0.1,
    isMuted: false, cyclePlaybackSpeed: vi.fn(), play: vi.fn(), pause: vi.fn(),
    setPlaybackRate: vi.fn(), setPlaybackVolume: vi.fn(), setPlaybackMusicVolume: vi.fn(), toggleMusic: vi.fn(),
    ...over,
  };
}
const gear = () => document.querySelector(".theater-progress-bar-buttons.right img.player-ui");

describe("Theater transport", () => {
  beforeEach(() => { ctl = makeCtl(); });

  // KNOWN DEFECT: play/pause is `<img className="player-ui" onClick>` (Theater.js:~1546): not a button, not focusable, no accessible name; keyboard/AT users cannot start or stop narration.
  it.fails("play/pause is a named button", () => {
    render(<TheaterProgressBar />);
    expect(screen.getByRole("button", { name: /play|pause/i })).toBeInTheDocument();
  });

  // KNOWN DEFECT: same control: its name/state never changes with isPlaying (no aria-pressed or label swap).
  it.fails("play/pause name or aria-pressed reflects the playing state", () => {
    ctl = makeCtl({ isPlaying: true });
    render(<TheaterProgressBar />);
    expect(screen.getByRole("button", { name: /pause/i })).toBeInTheDocument();
  });

  // KNOWN DEFECT: activating the transport by keyboard is impossible (img, no tabindex, no key handler).
  it.fails("Enter/Space on the focused transport control toggles playback", () => {
    render(<TheaterProgressBar />);
    const btn = screen.getByRole("button", { name: /play/i });
    btn.focus();
    userEvent.type(btn, "{space}", { skipClick: true });
    expect(ctl.play).toHaveBeenCalled();
  });

  // KNOWN DEFECT: the playback-rate chip is `<div className="playbackRateIcon" onClick>` (Theater.js:~1553): not a button.
  it.fails("the playback-speed chip is a named button", () => {
    render(<TheaterProgressBar />);
    expect(screen.getByRole("button", { name: /1\.0|speed|rate/i })).toBeInTheDocument();
  });

  // KNOWN DEFECT: the progress bar is a bare div with onClick-to-seek (Theater.js:~1543): no role=slider/progressbar, no aria-valuenow, no arrow-key seeking.
  it.fails("the seek bar is an operable slider", () => {
    render(<TheaterProgressBar />);
    expect(screen.getByRole("slider", { name: /\S/ })).toBeInTheDocument();
  });

  // KNOWN DEFECT: settings gear is `<img onClick>` (Theater.js:~1559): no button role, no name, no aria-expanded.
  it.fails("the settings gear is a button with aria-expanded", () => {
    render(<TheaterProgressBar />);
    const g = screen.getByRole("button", { name: /settings|playback/i });
    expect(g).toHaveAttribute("aria-expanded", "false");
  });
});

describe("Theater playback settings panel", () => {
  beforeEach(() => { ctl = makeCtl(); });
  const open = () => {
    render(<TheaterProgressBar />);
    userEvent.click(gear());
  };

  it("opens on click and moves focus to the first slider", async () => {
    open();
    expect(document.querySelector(".theater-config")).toBeInTheDocument();
    await waitFor(() => expect(document.getElementById("speedInput")).toHaveFocus());
  });

  it("Esc closes the panel", () => {
    open();
    fireEvent.keyDown(document.activeElement, { key: "Escape", code: "Escape", keyCode: 27 });
    expect(document.querySelector(".theater-config")).toBeNull();
  });

  it("the music switch is an accessible switch", () => {
    open();
    expect(screen.getByRole("switch")).toBeChecked();
  });

  // KNOWN DEFECT: the three range inputs have no <label>/aria-label (Theater.js:~1613,~1623,~1634): the visible text is a sibling div, so screen readers announce three unnamed sliders.
  it.fails("each range input has an accessible name", () => {
    open();
    const sliders = screen.getAllByRole("slider");
    expect(sliders.length).toBe(3);
    sliders.forEach((s) => expect(s).toHaveAccessibleName(/\S/));
  });

  // KNOWN DEFECT: panel has no role/label and no aria-expanded on its opener (Theater.js:~1608).
  it.fails("the panel is exposed as a labelled region or dialog", () => {
    open();
    const panel = document.querySelector(".theater-config");
    expect(panel.getAttribute("role")).toBeTruthy();
    expect(panel.getAttribute("aria-label") || panel.getAttribute("aria-labelledby")).toBeTruthy();
  });

  // KNOWN DEFECT: Esc closes the panel but focus is not returned to the gear (Theater.js:~1600; the gear is also unfocusable).
  it.fails("Esc returns focus to the gear that opened the panel", async () => {
    open();
    await expectFocusMovesInside(() => document.querySelector(".theater-config"));
    pressEscape();
    expect(document.querySelector(".theater-config")).toBeNull();
    expect(document.activeElement).toBe(gear());
  });

  // KNOWN DEFECT: Enter anywhere in the panel closes it (Theater.js:1600), so pressing Enter on the music switch dismisses the panel instead of toggling.
  it.fails("Enter on the music switch does not dismiss the panel", () => {
    open();
    const sw = screen.getByRole("switch");
    sw.focus();
    fireEvent.keyDown(sw, { key: "Enter", code: "Enter", keyCode: 13 });
    expect(document.querySelector(".theater-config")).not.toBeNull();
  });
});
