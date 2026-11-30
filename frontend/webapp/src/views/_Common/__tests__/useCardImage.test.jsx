import { render, act } from "@testing-library/react";
import { vi } from "vitest";
import CardImage from "../CardImage";

// IntersectionObserver + Image stand-ins: the test decides when a card comes
// near the screen and when its picture finishes (or fails) loading.
// The hook shares one observer per scroll root across cards, so keep every
// instance ever made and look a card's observer up by membership.
const ioInstances = [];
let images;
class FakeIO {
  constructor(cb, opts) { this.cb = cb; this.opts = opts; this.els = new Set(); ioInstances.push(this); }
  observe(el) { this.els.add(el); }
  unobserve(el) { this.els.delete(el); }
  disconnect() { this.els.clear(); }
  enter(el) { this.cb([{ target: el, isIntersecting: true }]); }
}
class FakeImage {
  constructor() { images.push(this); }
  set src(v) { this._src = v; }
  get src() { return this._src; }
}

beforeEach(() => {
  images = [];
  vi.stubGlobal("IntersectionObserver", FakeIO);
  vi.stubGlobal("Image", FakeImage);
});
afterEach(() => vi.unstubAllGlobals());

const body = (c) => c.querySelector(".cardImage");
const observerOf = (el) => ioInstances.find((io) => io.els.has(el));

describe("CardImage (lazy card artwork)", () => {
  it("requests nothing until the card nears the screen, with a placeholder meanwhile", () => {
    const { container } = render(<CardImage className="personInfo" src="https://m/people/nephi1" />);
    const el = body(container);
    expect(images).toHaveLength(0);
    expect(el.style.backgroundImage).toBe("");
    expect(el.className).toContain("card-body");
    expect(el.className).not.toContain("is-loaded");
    expect(observerOf(el).opts.rootMargin).toMatch(/px/);
  });

  it("shows the picture only once it has loaded", () => {
    const { container } = render(<CardImage src="https://m/people/nephi1" />);
    const el = body(container);
    act(() => observerOf(el).enter(el));
    expect(images).toHaveLength(1);
    expect(images[0].src).toBe("https://m/people/nephi1");
    expect(el.style.backgroundImage).toBe("");
    act(() => images[0].onload());
    expect(el.style.backgroundImage).toContain("https://m/people/nephi1");
    expect(el.className).toContain("is-loaded");
  });

  it("reports a failed picture through onFail and never paints it", () => {
    const onFail = vi.fn();
    const { container } = render(<CardImage bodyClass="" className="matterImg" src="https://m/matters/x" onFail={onFail} />);
    const el = body(container);
    act(() => observerOf(el).enter(el));
    act(() => images[0].onerror());
    expect(onFail).toHaveBeenCalledTimes(1);
    expect(el.style.backgroundImage).toBe("");
  });

  it("a card reused for another entity does not keep the old picture", () => {
    const { container, rerender } = render(<CardImage src="https://m/a" />);
    const el = body(container);
    act(() => observerOf(el).enter(el));
    act(() => images[0].onload());
    rerender(<CardImage src="https://m/b" />);
    expect(el.style.backgroundImage).toBe("");
  });

  it("loads at once where IntersectionObserver is missing", () => {
    vi.stubGlobal("IntersectionObserver", undefined);
    render(<CardImage src="https://m/a" />);
    expect(images).toHaveLength(1);
  });
});
