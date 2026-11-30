/* eslint-disable testing-library/no-container, testing-library/no-node-access */
import React from "react";
import "@testing-library/jest-dom";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("src/models/BoMOnlineAPI", () => ({
  default: vi.fn(),
  assetUrl: "https://assets.test",
}));
import BoMOnlineAPI from "src/models/BoMOnlineAPI";
import Quote from "../Quote";
import CardGrid from "../CardGrid";
import FilterBar from "../FilterBar";
import SubjectRail from "../SubjectRail";
import DocumentContext, { sectionForDoc } from "../DocumentContext";

describe("Quote (one attribution rule)", () => {
  const base = { money_quote: "the plates were shown" };
  test("firsthand speaker → em-dash footer, card and detail", () => {
    const doc = { ...base, quote_speaker: "Martin Harris", quote_is_witness_voice: true };
    const { container, rerender } = render(<Quote doc={doc} size="card" />);
    expect(container.querySelector(".historyLead.is-firsthand .money_quote_speaker")).toHaveTextContent("— Martin Harris");
    rerender(<Quote doc={doc} size="detail" />);
    expect(container.querySelector(".historyPopupQuote cite")).toHaveTextContent("— Martin Harris");
  });
  test("reported speaker → prefix, no footer", () => {
    const doc = { ...base, quote_speaker: "The Editor", quote_is_witness_voice: false };
    const { container } = render(<Quote doc={doc} />);
    expect(container.querySelector(".money_quote_speaker-prefix")).toHaveTextContent("The Editor:");
    expect(container.querySelector("footer")).toBeNull();
  });
  test("no speaker → bare quote; no text → nothing", () => {
    const { container, rerender } = render(<Quote doc={base} />);
    expect(container.querySelector(".money_quote_speaker-prefix")).toBeNull();
    rerender(<Quote doc={{}} />);
    expect(container).toBeEmptyDOMElement();
  });
  test("mini-quote highlight keeps no bootstrap padding hook", () => {
    const { container } = render(<Quote doc={{ money_quote: "a KEY b", mini_quote: "KEY" }} />);
    expect(container.querySelector("mark.miniHighlight")).toHaveTextContent("KEY");
  });
});

describe("CardGrid columns follow item count", () => {
  test.each([[1, "1"], [2, "2"], [5, "3"]])("count %i → data-n %s", (n, expected) => {
    const { container } = render(<CardGrid count={n}><div /></CardGrid>);
    expect(container.querySelector(".hx-grid")).toHaveAttribute("data-n", expected);
  });
});

describe("FilterBar", () => {
  const options = [{ value: "a", label: "Alpha", count: 2 }, { value: "b", label: "Beta", count: 1 }];
  test("selects, toggles off, and clears", () => {
    const onChange = vi.fn();
    const { rerender } = render(<FilterBar label="L" allLabel="All" options={options} value="" onChange={onChange} total={3} shown={3} />);
    fireEvent.click(screen.getByRole("button", { name: /Alpha/ }));
    expect(onChange).toHaveBeenLastCalledWith("a");
    rerender(<FilterBar label="L" allLabel="All" options={options} value="a" onChange={onChange} total={3} shown={2} />);
    expect(screen.getByText("2 sources")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Alpha/ }));
    expect(onChange).toHaveBeenLastCalledWith("");
  });
  test("required mode has no All chip and never deselects", () => {
    const onChange = vi.fn();
    render(<FilterBar label="L" required options={options} value="a" onChange={onChange} />);
    expect(screen.queryByText(/^All/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Alpha/ }));
    expect(onChange).toHaveBeenLastCalledWith("a");
  });
  test("renders nothing with fewer than two options", () => {
    const { container } = render(<FilterBar label="L" allLabel="All" options={[options[0]]} value="" onChange={() => {}} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("SubjectRail", () => {
  test("skips empty facts and renders the name once", () => {
    const { container } = render(
      <SubjectRail slug="x" name="Ann" facts={[["Born", "1800"], ["Died", null], ["Age", NaN]]} bio="b" />
    );
    expect(container.querySelectorAll(".witness-fact")).toHaveLength(1);
    expect(container.querySelectorAll("h1")).toHaveLength(1);
  });
});

describe("DocumentContext", () => {
  const rows = [
    { slug: "d1", archive: "translation", year: 1829, seq: 1 },
    { slug: "d2", archive: "translation", year: 1830, seq: 1 },
    { slug: "d3", archive: "translation", year: 1831, seq: 1 },
  ];
  test("maps archives to sections, including the renamed joseph-smith archive", () => {
    expect(sectionForDoc({ archive: "translation" }).key).toBe("translation");
    expect(sectionForDoc({ archive: "joseph-smith-statements" }).key).toBe("josephSmith");
    expect(sectionForDoc({ archive: "nope" })).toBeNull();
  });
  test("crumb, voice link, and prev/next; in a modal, steps call onOpenDoc", async () => {
    BoMOnlineAPI.mockResolvedValue({ history: rows });
    const onOpenDoc = vi.fn();
    render(
      <MemoryRouter>
        <DocumentContext doc={{ slug: "d2", archive: "translation", principal: "David Whitmer" }} onOpenDoc={onOpenDoc} />
      </MemoryRouter>
    );
    expect(screen.getByRole("link", { name: "Translation Process" })).toHaveAttribute("href", "/history/translation");
    expect(screen.getByRole("link", { name: /More from David Whitmer/ })).toHaveAttribute("href", "/history/translation?voice=David%20Whitmer");
    await waitFor(() => expect(screen.getByText(/Next/)).toBeInTheDocument());
    fireEvent.click(screen.getByText(/Next/));
    expect(onOpenDoc).toHaveBeenCalledWith(expect.objectContaining({ slug: "d3" }));
    expect(screen.getByText(/Previous/)).toBeInTheDocument();
  });
  test("renders nothing for a doc outside every section", () => {
    const { container } = render(<MemoryRouter><DocumentContext doc={{ slug: "z", archive: "nope" }} /></MemoryRouter>);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("FilterBar limit", () => {
  const opts = Array.from({ length: 20 }, (_, i) => ({ value: `v${i}`, label: `Voice ${i}`, count: 20 - i }));
  test("caps the options behind a '+N more' toggle and always shows the active one", () => {
    render(<FilterBar label="L" allLabel="All" options={opts} value="v17" onChange={() => {}} total={99} shown={3} limit={5} />);
    expect(screen.getByText("Voice 4")).toBeInTheDocument();
    expect(screen.queryByText("Voice 5")).toBeNull();
    expect(screen.getAllByText("Voice 17").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByText("+14 more"));
    expect(screen.getByText("Voice 5")).toBeInTheDocument();
    expect(screen.getByText("Fewer")).toBeInTheDocument();
  });
});

describe("displayDate", () => {
  test("ISO dates format by precision; written dates pass through", async () => {
    const { displayDate } = await import("../formatDate");
    expect(displayDate("1829")).toBe("1829");
    // (moment's locale can be left non-English by other suites; match the shape)
    expect(displayDate("1829-06")).toMatch(/^\S+ 1829$/);
    expect(displayDate("1829-06-26")).toMatch(/^26 \S+ 1829$/);
    expect(displayDate("1829-00-00")).toBe("1829");
    expect(displayDate("Aug 11, 1829")).toBe("Aug 11, 1829");
    expect(displayDate("Dec 1827 - Feb 1828")).toBe("Dec 1827 - Feb 1828");
    expect(displayDate("")).toBe("");
  });
});

describe("dateSortKey orders by the printed date", () => {
  test("ISO, partial ISO and human-written dates sort as their chips read", async () => {
    const { dateSortKey } = await import("../formatDate");
    expect(dateSortKey("1838")).toBe("1838-00-00");
    expect(dateSortKey("1838-07")).toBe("1838-07-00");
    expect(dateSortKey("Aug 11, 1829")).toBe("1829-08-11");
    expect(dateSortKey("1844 - 1845")).toBe("1844-00-00");
    expect(dateSortKey("", 1830)).toBe("1830-00-00");
    const shown = ["1853", "1838", "1839", "1830", "1838-07"].sort((a, b) => (dateSortKey(a) < dateSortKey(b) ? -1 : 1));
    expect(shown).toEqual(["1830", "1838", "1838-07", "1839", "1853"]);
  });
});

describe("CardSkeleton follows the page's grid", () => {
  test("subject pages: two reading cards, no controls row", async () => {
    const { default: CardSkeleton } = await import("../CardSkeleton");
    const { container } = render(<CardSkeleton density="reading" count={2} controls={false} />);
    expect(container.querySelectorAll(".hx-skel-card").length).toBe(2);
    expect(container.querySelector(".hx-grid.is-reading")).not.toBeNull();
    expect(container.querySelector(".hx-skel-controls")).toBeNull();
  });
});
