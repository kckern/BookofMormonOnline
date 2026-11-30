/* eslint-disable testing-library/no-container, testing-library/no-node-access */
import React from "react";
import "@testing-library/jest-dom";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import BoMOnlineAPI from "src/models/BoMOnlineAPI";
import { useAppController } from "src/contexts/AppControllerContext";
import HistoryArchiveFeed, { groupByYearAscending, groupByDecadeAscending, principalOptions, shouldPackFeed, packGroups, flowItems } from "../HistoryArchiveFeed";

vi.mock("src/models/BoMOnlineAPI", () => ({ __esModule: true, default: vi.fn(), assetUrl: "https://media.test" }));
vi.mock("src/contexts/AppControllerContext");

const MULTI = [
  { slug: "a", id: 1, event_year: 1830, seq: 2, date: "1830-03-26", principal: "Joseph Smith, Jr.", document: "Doc A", citation: "Cite A.", money_quote: "I translated by the gift of God", quote_speaker: "Joseph Smith, Jr.", quote_is_witness_voice: true },
  { slug: "b", id: 2, event_year: 1829, seq: 1, date: "1829", principal: "Oliver Cowdery", document: "Doc B", citation: "Cite B.", money_quote: "day of days", quote_speaker: "Oliver Cowdery", quote_is_witness_voice: true },
  { slug: "c", id: 3, event_year: 1830, seq: 1, date: "1830", principal: "David Whitmer", document: "Doc C", citation: "Cite C.", money_quote: "a seer stone", quote_speaker: "David Whitmer", quote_is_witness_voice: true },
];
const SINGLE = [
  { slug: "j1", event_year: 1830, seq: 1, date: "1830", principal: "Joseph Smith", document: "JS 1", citation: "C1.", money_quote: "by the gift and power of God" },
  { slug: "j2", event_year: 1831, seq: 1, date: "1831", principal: "Joseph Smith", document: "JS 2", citation: "C2.", money_quote: "the fulness of the everlasting gospel" },
];

describe("archive feed helpers", () => {
  test("groupByYearAscending buckets ascending, seq-ordered within a year", () => {
    const buckets = groupByYearAscending(MULTI);
    expect(buckets.map((x) => x.year)).toEqual([1829, 1830]);
    expect(buckets[1].items.map((d) => d.slug)).toEqual(["c", "a"]);
  });
  test("groupByYearAscending puts undated docs last", () => {
    const buckets = groupByYearAscending([...MULTI, { slug: "z", seq: 0 }]);
    expect(buckets[buckets.length - 1].year).toBeNull();
    expect(buckets[buckets.length - 1].items[0].slug).toBe("z");
  });
  test("principalOptions returns distinct principals with counts, most-frequent first", () => {
    const opts = principalOptions([...MULTI, { principal: "Joseph Smith, Jr." }]);
    expect(opts[0]).toEqual(["Joseph Smith, Jr.", 2]);
    expect(opts.map((o) => o[0])).toContain("Oliver Cowdery");
  });
  test("groupByDecadeAscending buckets by decade, ascending, undated last", () => {
    const b = groupByDecadeAscending([
      { event_year: 1831, seq: 1 },
      { event_year: 1838, seq: 2 },
      { event_year: 1844, seq: 1 },
      { event_year: 1876, seq: 1 },
      { seq: 0 },
    ]);
    expect(b.map((x) => x.decade)).toEqual([1830, 1840, 1870, null]);
    expect(b[0].items.map((d) => d.event_year)).toEqual([1831, 1838]);
  });
  test("shouldPackFeed packs wide/sparse archives (>40yr span), not dense ones", () => {
    const wide = groupByYearAscending([{ event_year: 1827, seq: 1 }, { event_year: 1998, seq: 1 }]);
    const dense = groupByYearAscending([{ event_year: 1829, seq: 1 }, { event_year: 1844, seq: 1 }]);
    expect(shouldPackFeed(wide)).toBe(true);
    expect(shouldPackFeed(dense)).toBe(false);
    expect(shouldPackFeed(groupByYearAscending([{ event_year: 1830, seq: 1 }]))).toBe(false);
  });
});

describe("HistoryArchiveFeed view", () => {
  const setPopUp = vi.fn();
  beforeEach(() => {
    useAppController.mockReturnValue({ functions: { setPopUp } });
  });
  const setup = (archive, sectionKey) =>
    render(
      <MemoryRouter>
        <HistoryArchiveFeed archive={archive} sectionKey={sectionKey} />
      </MemoryRouter>
    );

  test("renders year headers, the section title, and a money-quote card per account", async () => {
    BoMOnlineAPI.mockResolvedValue({ history: MULTI });
    setup("translation", "translation");
    await waitFor(() => expect(screen.getByRole("heading", { name: "1829" })).toBeInTheDocument());
    expect(screen.getByRole("heading", { name: /Translation Process/ })).toBeInTheDocument();
    expect(screen.getByText(/I translated by the gift of God/)).toBeInTheDocument();
  });

  test("the person filter narrows to one voice (multi-principal archive)", async () => {
    BoMOnlineAPI.mockResolvedValue({ history: MULTI });
    setup("translation", "translation");
    await waitFor(() => expect(screen.getByText(/a seer stone/)).toBeInTheDocument());
    fireEvent.click(within(screen.getByRole("group")).getByRole("button", { name: /David Whitmer/ }));
    expect(screen.getByText(/a seer stone/)).toBeInTheDocument();
    expect(screen.queryByText(/I translated by the gift of God/)).toBeNull();
  });

  test("the filter is hidden for a single-principal archive (joseph)", async () => {
    BoMOnlineAPI.mockResolvedValue({ history: SINGLE });
    setup("joseph-smith-statements", "josephSmith");
    await waitFor(() => expect(screen.getByText(/by the gift and power of God/)).toBeInTheDocument());
    expect(screen.queryByRole("group")).toBeNull();
    expect(screen.getByText(/the fulness of the everlasting gospel/)).toBeInTheDocument();
  });

  test("clicking a card opens the history popup with the section's underSlug", async () => {
    BoMOnlineAPI.mockResolvedValue({ history: MULTI });
    setup("translation", "translation");
    await waitFor(() => expect(screen.getByText(/day of days/)).toBeInTheDocument());
    fireEvent.click(screen.getByText(/day of days/));
    expect(setPopUp).toHaveBeenCalledWith(
      expect.objectContaining({ type: "history", ids: ["b"], underSlug: "history/translation" })
    );
  });
});

describe("packGroups — sparse groups share a row", () => {
  const g = (n, k) => ({ key: k, items: Array.from({ length: n }, (_, i) => ({ slug: `${k}${i}` })) });
  test("consecutive single-card groups pack three to a row, order kept", () => {
    const rows = packGroups([g(24, "a"), g(1, "b"), g(1, "c"), g(1, "d"), g(1, "e")]);
    expect(rows.map((r) => [r.packed, r.groups.map((x) => x.key).join("")])).toEqual([
      [false, "a"],
      [true, "bcd"],
      [true, "e"],
    ]);
  });
  test("a 1 + 2 pair fills a row; 2 + 2 cannot, but each keeps the row's tracks", () => {
    expect(packGroups([g(1, "a"), g(2, "b")]).map((r) => r.packed)).toEqual([true]);
    expect(packGroups([g(2, "a"), g(2, "b")]).map((r) => [r.packed, r.groups.length])).toEqual([[true, 1], [true, 1]]);
  });
  test("a full group breaks a run and keeps its own grid", () => {
    const rows = packGroups([g(1, "a"), g(3, "b"), g(1, "c")]);
    expect(rows.map((r) => r.packed)).toEqual([true, false, true]);
  });
});

describe("flowItems — one continuous chronological flow", () => {
  const g = (n, k) => ({ key: k, items: Array.from({ length: n }, (_, i) => ({ slug: `${k}${i}` })) });
  test("keeps order; the first card of each group carries the heading", () => {
    const items = flowItems([g(2, "a"), g(1, "b"), g(2, "c")], 3);
    expect(items.map((x) => x.doc.slug)).toEqual(["a0", "a1", "b0", "c0", "c1"]);
    expect(items.map((x) => x.first)).toEqual([true, false, true, true, false]);
  });
  test("a later card continues its group's heading rule only on the opening row", () => {
    // 3 cols: a0 a1 b0 | b1 b2 b3 — b opens at col 3, so b1.. are on the next row
    const items = flowItems([g(2, "a"), g(4, "b")], 3);
    expect(items.map((x) => x.continues)).toEqual([false, true, false, false, false, false]);
    expect(items.map((x) => x.firstRow)).toEqual([true, true, true, false, false, false]);
    // 2 cols: a0 a1 | b0 b1 | b2 b3 — b1 shares b0's row
    expect(flowItems([g(2, "a"), g(4, "b")], 2).map((x) => x.continues)).toEqual([false, true, false, true, false, false]);
  });
});

describe("feed renders a time-grouped archive as one flow", () => {
  test("sparse decades share rows; headings keep their jump-bar ids", async () => {
    useAppController.mockReturnValue({ functions: { setPopUp: vi.fn() } });
    BoMOnlineAPI.mockResolvedValue({
      history: [
        { slug: "x1", event_year: 1829, date: "1829", principal: "A", document: "D1", teaser: "<p>T1</p>" },
        { slug: "x2", event_year: 1921, date: "1921", principal: "B", document: "D2", teaser: "<p>T2</p>" },
        { slug: "x3", event_year: 1931, date: "Nov 27, 1931", principal: "C", document: "D3", teaser: "<p>T3</p>" },
      ],
    });
    const { container } = render(
      <MemoryRouter>
        <HistoryArchiveFeed archive="translation" sectionKey="translation" />
      </MemoryRouter>
    );
    await waitFor(() => expect(container.querySelectorAll(".historySourceCard").length).toBe(3));
    // 1829 (1820s) then 1920s, 1930s — wide span → decades, one flow, no per-group grids
    const flow = container.querySelector(".hx-flow");
    expect(flow).not.toBeNull();
    expect(flow.querySelectorAll(".hx-flow-item").length).toBe(3);
    expect(container.querySelector(".hx-pack")).toBeNull();
    expect([...flow.querySelectorAll("h2")].map((h) => h.id)).toEqual(["grp-1820", "grp-1920", "grp-1930"]);
    // a human-written date is shown as written, not "Invalid date"
    expect(container.textContent).toContain("Nov 27, 1931");
    expect(container.textContent).not.toContain("Invalid date");
  });
});

describe("editorial packs split head and body", () => {
  test("a packed narrative renders its heading and cards on separate tracks", async () => {
    useAppController.mockReturnValue({ functions: { setPopUp: vi.fn() } });
    BoMOnlineAPI.mockResolvedValue({
      history: [
        { slug: "n1", narrative: "lehi-exodus-passover", seq: 1, date: "1870", document: "D1", teaser: "<p>T1</p>" },
        { slug: "n2", narrative: "lehi-tabernacle", seq: 2, date: "1870", document: "D2", teaser: "<p>T2</p>" },
      ],
    });
    const { container } = render(
      <MemoryRouter>
        <HistoryArchiveFeed archive="lost-116-pages" sectionKey="lostPages" groupBy="narrative" />
      </MemoryRouter>
    );
    await waitFor(() => expect(container.querySelectorAll(".historySourceCard").length).toBe(2));
    const cells = container.querySelectorAll(".hx-pack .hx-pack-cell");
    expect(cells.length).toBeGreaterThan(1);
    cells.forEach((c) => {
      expect(c.querySelector(":scope > .hx-pack-head h2")).not.toBeNull();
      expect(c.querySelector(":scope > .hx-pack-body")).not.toBeNull();
    });
  });
});
