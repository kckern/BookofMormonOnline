import tokenLabel from "../tokenLabel";

describe("tokenLabel", () => {
  it("turns <sup>n</sup> into the site's superscript digit", () => {
    expect(tokenLabel("Mosiah<sup>2</sup>")).toBe("Mosiah²");
    expect(tokenLabel("Alma<sup> 1 </sup>")).toBe("Alma¹");
  });
  it("drops any other markup and leaves plain labels alone", () => {
    expect(tokenLabel("<em>Lehi</em>")).toBe("Lehi");
    expect(tokenLabel("Zarahemla")).toBe("Zarahemla");
  });
  it("is empty for a missing label", () => {
    expect(tokenLabel(undefined)).toBe("");
  });
});
