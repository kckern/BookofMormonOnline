import moment from "moment";
import { label } from "src/models/Utils";

// The one History date formatter: year / month / full by string length. Safe on
// missing dates. Witness cards pass their own composition date instead (their
// `doc.date` column is corrupt on many rows; see witnessSources.compositionDate).
export const displayDate = (date) => {
  if (!date) return "";
  const len = String(date).length;
  return moment(date, [len === 4 ? "YYYY" : "YYYY-MM-DD"]).format(
    len === 4
      ? label("history_date_format_year")
      : len === 7
      ? label("history_date_format_month")
      : label("history_date_format_full")
  );
};
