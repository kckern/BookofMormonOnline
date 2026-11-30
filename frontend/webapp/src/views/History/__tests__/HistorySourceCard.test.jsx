/* eslint-disable testing-library/no-container, testing-library/no-node-access */
import React from "react";
import "@testing-library/jest-dom";
import { render, screen, fireEvent } from "@testing-library/react";
import HistorySourceCard, { withBrackets, isDuplicateTitle } from "../HistorySourceCard";

const base = {
  slug: "doc-1", id: 42, date: "1830-03-26", source: "Palmyra Freeman",
  document: "The Golden Bible", citation: "Palmyra Freeman, 1830.", teaser: "<p>An early notice.</p>",
};

describe("HistorySourceCard", () => {
  test("first-hand voice renders the quote then an em-dash attribution", () => {
    render(<HistorySourceCard doc={{ ...base, money_quote: "I saw the plates", quote_speaker: "Martin Harris", quote_is_witness_voice: true }} onOpen={vi.fn()} />);
    expect(screen.getByText(/I saw the plates/)).toBeInTheDocument();
    expect(screen.getByText(/—\s*Martin Harris/)).toBeInTheDocument();
  });

  test("reporter voice renders a speaker prefix before the quote", () => {
    render(<HistorySourceCard doc={{ ...base, money_quote: "the plates were shown", quote_speaker: "The Editor", quote_is_witness_voice: false }} onOpen={vi.fn()} />);
    expect(screen.getByText(/The Editor:/)).toBeInTheDocument();
    expect(screen.getByText(/the plates were shown/)).toBeInTheDocument();
  });

  test("editorial marks [ ... ] become styled spans", () => {
    const { container } = render(<HistorySourceCard doc={{ ...base, money_quote: "he [Joseph] saw [...] them", quote_speaker: "A Witness", quote_is_witness_voice: true }} onOpen={vi.fn()} />);
    const marks = [...container.querySelectorAll(".editorialMark")].map((n) => n.textContent);
    expect(marks).toContain("[Joseph]");
    expect(marks).toContain("[...]");
  });

  test("a doc with no money quote renders no blockquote (teaser carries it)", () => {
    const { container } = render(<HistorySourceCard doc={base} onOpen={vi.fn()} />);
    expect(container.querySelector(".historyLead")).toBeNull();
    expect(container.querySelector(".historyTeaserText")).toBeInTheDocument();
  });

  test("reception variant shows source + document; witness variant does not", () => {
    const { container: rc } = render(<HistorySourceCard doc={base} variant="reception" onOpen={vi.fn()} />);
    expect(rc.querySelector(".historySource")).toHaveTextContent("Palmyra Freeman");
    expect(rc.querySelector(".historyDocTitle")).toHaveTextContent("The Golden Bible");
    const { container: wc } = render(<HistorySourceCard doc={base} variant="witness" onOpen={vi.fn()} />);
    expect(wc.querySelector(".historySource")).toBeNull();
    expect(wc.querySelector(".historyDocTitle")).toBeNull();
  });

  test("clicking the card calls onOpen with the doc", () => {
    const onOpen = vi.fn();
    render(<HistorySourceCard doc={base} onOpen={onOpen} />);
    fireEvent.click(screen.getByText(/An early notice/));
    expect(onOpen).toHaveBeenCalledWith(base);
  });

  test("the mini quote excerpt is highlighted in place within the money quote", () => {
    const { container } = render(<HistorySourceCard doc={{ ...base, money_quote: "before the KEY PHRASE after", mini_quote: "KEY PHRASE", quote_speaker: null }} onOpen={vi.fn()} />);
    const mark = container.querySelector(".historyLead .miniHighlight");
    expect(mark).toBeInTheDocument();
    expect(mark).toHaveTextContent("KEY PHRASE");
    // the surrounding money quote text is preserved around the highlight
    expect(container.querySelector(".money_quote_text").textContent).toMatch(/before the KEY PHRASE after/);
  });

  test("an elided mini quote ([...]) highlights each excerpt separately", () => {
    const { container } = render(<HistorySourceCard doc={{ ...base, money_quote: "alpha beta gamma delta epsilon", mini_quote: "alpha beta [...] delta epsilon", quote_speaker: null }} onOpen={vi.fn()} />);
    const marks = [...container.querySelectorAll(".historyLead .miniHighlight")].map((n) => n.textContent);
    expect(marks).toEqual(["alpha beta", "delta epsilon"]);
    // the skipped middle words remain in the (un-highlighted) money quote
    expect(container.querySelector(".money_quote_text").textContent).toMatch(/alpha beta gamma delta epsilon/);
  });

  test("a bare-ellipsis (...) mini quote also highlights each excerpt", () => {
    const { container } = render(<HistorySourceCard doc={{ ...base, money_quote: "Joseph bore a powerful testimony to the guards of the divine authenticity", mini_quote: "a powerful testimony ... divine authenticity", quote_speaker: null }} onOpen={vi.fn()} />);
    const marks = [...container.querySelectorAll(".historyLead .miniHighlight")].map((n) => n.textContent);
    expect(marks).toEqual(["a powerful testimony", "divine authenticity"]);
  });

  test("no highlight when the mini quote is absent or not a verbatim substring", () => {
    const { container } = render(<HistorySourceCard doc={{ ...base, money_quote: "the whole quote", mini_quote: "not present", quote_speaker: null }} onOpen={vi.fn()} />);
    expect(container.querySelector(".miniHighlight")).toBeNull();
    expect(screen.getByText(/the whole quote/)).toBeInTheDocument();
  });

  test("withBrackets splits editorial marks from plain text", () => {
    const out = withBrackets("a [b] c");
    expect(out.filter((p) => p && p.props && p.props.className === "editorialMark")).toHaveLength(1);
  });

  test("a money quote with no speaker renders bare (no attribution)", () => {
    const { container } = render(<HistorySourceCard doc={{ ...base, money_quote: "It is spoken of as the Golden Bible", quote_speaker: null }} onOpen={vi.fn()} />);
    expect(container.querySelector(".historyLead")).toBeInTheDocument();
    expect(screen.getByText(/It is spoken of as the Golden Bible/)).toBeInTheDocument();
    expect(container.querySelector(".money_quote_attribution")).toBeNull();
    expect(container.querySelector(".money_quote_speaker-prefix")).toBeNull();
  });
});

describe("firsthand badge on a subject page", () => {
  const doc = (speaker) => ({
    slug: "s", date: "1853", document: "D", citation: "c", teaser: "<p>t</p>",
    money_quote: "q", quote_speaker: speaker, quote_is_witness_voice: true,
  });
  test("wears 'In his own words' only when the speaker is the page's subject", () => {
    const { container: a } = render(<HistorySourceCard doc={doc("Joseph Smith")} subject="Joseph Smith" onOpen={vi.fn()} />);
    expect(a.querySelector(".firsthand-badge")).toBeInTheDocument();
    const { container: b } = render(<HistorySourceCard doc={doc("Lucy Mack Smith")} subject="Joseph Smith" onOpen={vi.fn()} />);
    expect(b.querySelector(".firsthand-badge")).toBeNull();
    // still attributed to her as a firsthand voice
    expect(b.querySelector(".money_quote_speaker")).toHaveTextContent("Lucy Mack Smith");
  });
  // Witness pages pass the witness's principalNames: punctuation variants and the group
  // statement they signed count; a hostile reporter paraphrasing it (Thomas Ford) does not.
  test("a list of subject names matches punctuation variants and the signed group statement", () => {
    const names = ["Peter Whitmer Jr.", "Eight Witnesses"];
    const badge = (speaker) => render(<HistorySourceCard doc={doc(speaker)} subject={names} onOpen={vi.fn()} />)
      .container.querySelector(".firsthand-badge");
    expect(badge("Peter Whitmer, Jr.")).toBeInTheDocument();
    expect(badge("Eight Witnesses")).toBeInTheDocument();
    expect(badge("Thomas Ford")).toBeNull();
    expect(badge(undefined)).toBeNull();
  });
  test("the badge wording can follow the subject ('In her own words')", () => {
    const { container } = render(<HistorySourceCard doc={doc("Lucy Mack Smith")} subject={["Lucy Mack Smith"]}
      ownWordsLabel="In her own words" onOpen={vi.fn()} />);
    expect(container.querySelector(".firsthand-badge")).toHaveTextContent("In her own words");
  });
  test("without a subject the badge behaves as before", () => {
    const { container } = render(<HistorySourceCard doc={doc("Anyone")} onOpen={vi.fn()} />);
    expect(container.querySelector(".firsthand-badge")).toBeInTheDocument();
  });
});

describe("facsimile thumbnail", () => {
  const withId = { slug: "s", id: 42, date: "1830", document: "D", citation: "c", teaser: "<p>t</p>" };
  test("rendered only for documents that have facsimile pages", () => {
    const { container } = render(<HistorySourceCard doc={{ ...withId, pages: 3, aspect: 1.3 }} onOpen={vi.fn()} />);
    const img = container.querySelector(".historyThumb img");
    expect(img).toBeInTheDocument();
    expect(img.getAttribute("src")).toMatch(/\/history\/thumbs\/0042$/);
  });
  test("not requested at all when there are no pages (Translation docs have none), so nothing 404s or collapses", () => {
    const { container } = render(<HistorySourceCard doc={{ ...withId, pages: 0 }} onOpen={vi.fn()} />);
    expect(container.querySelector(".historyThumb")).toBeNull();
    expect(container.querySelector("img")).toBeNull();
    const { container: c2 } = render(<HistorySourceCard doc={{ ...withId }} onOpen={vi.fn()} />);
    expect(c2.querySelector(".historyThumb")).toBeNull();
  });
  test("a document without an aspect still gets its thumbnail when it has pages (2 Reception docs)", () => {
    const { container } = render(<HistorySourceCard doc={{ ...withId, pages: 2, aspect: null }} onOpen={vi.fn()} />);
    expect(container.querySelector(".historyThumb img")).toBeInTheDocument();
  });
});

describe("document title vs teaser", () => {
  test("a title that repeats the teaser is not printed twice; entities decode", () => {
    const doc = { slug: "t", document: "Jesse Smith refers to Joseph&#x27;s spectacles.", teaser: "<p>Jesse Smith refers to Joseph's spectacles.</p>" };
    const { container } = render(<HistorySourceCard doc={doc} variant="reception" />);
    expect(container.querySelector(".historyDocTitle")).toBeNull();
    expect(isDuplicateTitle(doc.document, doc.teaser)).toBe(true);
  });
  test("a short real title the teaser mentions is kept, decoded", () => {
    const doc = { slug: "u", document: "American Antiquities &amp; Discoveries", teaser: "<p>A critique in American Antiquities &amp; Discoveries of the origins of the Book of Mormon and the lost tribes.</p>" };
    const { container } = render(<HistorySourceCard doc={doc} variant="reception" />);
    expect(container.querySelector(".historyDocTitle")).toHaveTextContent("American Antiquities & Discoveries");
  });
  test("with no source, the byline shares the header row (no has-source)", () => {
    const { container } = render(<HistorySourceCard doc={{ slug: "v", author: "Lucius Fenn", date: "Feb 12, 1830" }} variant="reception" displayDate={(d) => d} />);
    expect(container.querySelector(".historyHeader")).not.toHaveClass("has-source");
  });
});
