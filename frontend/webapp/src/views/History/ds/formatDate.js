import moment from "moment";
import labelOr from "src/views/Home/tiles/_ds/labelOr";

const ISO = /^\d{4}(-\d{2}(-\d{2})?)?$/;

// The one History date formatter: year / month / full by string length. Safe on
// missing dates. Witness cards pass their own composition date instead (their
// `doc.date` column is corrupt on many rows; see witnessSources.compositionDate).
// Only ISO-shaped dates are reformatted. The translation archive stores dates
// already written for people ("Aug 11, 1829", "Apr 1829", "1838 - 1839"); forcing
// those through the ISO parse printed "Invalid date" or a false "1 Jan 1829".
export const displayDate = (date) => {
  if (!date) return "";
  const s = String(date).trim();
  if (!ISO.test(s)) return s;
  // "1829-00" / "1829-00-00": a year with placeholder month/day.
  const parts = s.split("-");
  const len = parts[1] === "00" ? 4 : parts[2] === "00" ? 7 : s.length;
  const iso = s.slice(0, len);
  const m = moment(iso, [len === 4 ? "YYYY" : len === 7 ? "YYYY-MM" : "YYYY-MM-DD"], true);
  if (!m.isValid()) return parts[0];
  // labelOr: label() returns " " until the dictionary loads, which rendered dates blank
  // and then re-flowed the page when the labels arrived. English fallbacks keep the
  // first paint identical to the final one.
  return m.format(
    len === 4
      ? labelOr("history_date_format_year", "YYYY")
      : len === 7
      ? labelOr("history_date_format_month", "MMM YYYY")
      : labelOr("history_date_format_full", "D MMM YYYY")
  );
};

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const pad = (n) => String(n).padStart(2, "0");

// A sortable "YYYY-MM-DD" key for the date a card PRINTS (displayDate's input), so
// a list ordered by it reads in the order its date chips say. Missing parts sort
// first within their year/month ("1838" < "1838-07" < "1838-07-02"). Human-written
// dates ("Aug 11, 1829", "1844 - 1845") key on their first year and month name.
// `fallbackYear` (e.g. event_year) is used only when the date carries no year.
export const dateSortKey = (date, fallbackYear) => {
  const s = String(date || "").trim();
  if (ISO.test(s)) {
    const [y, m = "00", d = "00"] = s.split("-");
    return `${y}-${m}-${d}`;
  }
  const y = /\b(\d{4})\b/.exec(s);
  if (!y) return Number(fallbackYear) > 0 ? `${fallbackYear}-00-00` : "9999-99-99";
  const mi = MONTHS.findIndex((mm) => new RegExp(`\\b${mm}`, "i").test(s));
  const day = /\b(\d{1,2})\b/.exec(s.replace(y[1], ""));
  return `${y[1]}-${mi >= 0 ? pad(mi + 1) : "00"}-${mi >= 0 && day ? pad(day[1]) : "00"}`;
};
