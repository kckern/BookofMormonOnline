import moment from "moment";
import labelOr from "src/views/Home/tiles/_ds/labelOr";

// The one History date formatter: year / month / full by string length. Safe on
// missing dates. Witness cards pass their own composition date instead (their
// `doc.date` column is corrupt on many rows; see witnessSources.compositionDate).
export const displayDate = (date) => {
  if (!date) return "";
  const len = String(date).length;
  // labelOr: label() returns " " until the dictionary loads, which rendered dates blank
  // and then re-flowed the page when the labels arrived. English fallbacks keep the
  // first paint identical to the final one.
  return moment(date, [len === 4 ? "YYYY" : "YYYY-MM-DD"]).format(
    len === 4
      ? labelOr("history_date_format_year", "YYYY")
      : len === 7
      ? labelOr("history_date_format_month", "MMM YYYY")
      : labelOr("history_date_format_full", "D MMM YYYY")
  );
};
