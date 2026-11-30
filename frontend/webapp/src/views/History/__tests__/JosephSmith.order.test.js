import { sortByShownDate } from "../JosephSmith";

vi.mock("src/models/BoMOnlineAPI", () => ({ __esModule: true, default: vi.fn(), assetUrl: "https://media.test" }));
vi.mock("src/contexts/AppControllerContext");

// The page once ordered by event_year, so a 1853 recollection of an 1823 event sat
// between the 1838 and 1839 cards and the date chips read 1838, 1853, 1839, 1830.
describe("Joseph Smith statements order by the date the card prints", () => {
  test("printed date, then seq", () => {
    const rows = [
      { slug: "a", date: "1838", event_year: 1823, seq: 1727 },
      { slug: "b", date: "1853", event_year: 1823, seq: 1728 },
      { slug: "c", date: "1839", event_year: 1830, seq: 1720 },
      { slug: "d", date: "1830", event_year: 1830, seq: 1729 },
      { slug: "e", date: "1838-07", event_year: 1838, seq: 1742 },
      { slug: "f", date: "1838-07", event_year: 1838, seq: 1735 },
    ];
    expect(sortByShownDate(rows).map((r) => r.date)).toEqual(["1830", "1838", "1838-07", "1838-07", "1839", "1853"]);
    expect(sortByShownDate(rows).filter((r) => r.date === "1838-07").map((r) => r.slug)).toEqual(["f", "e"]);
  });
});
