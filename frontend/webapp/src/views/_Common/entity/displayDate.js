import moment from "moment";
import labelOr from "src/views/Home/tiles/_ds/labelOr";

// Moved out of PopUp.js so HistoryBody can format dates without importing the
// popup (and with it Study/Commentary/Narration/Victory). PopUp.js re-exports
// this, so existing importers — Drawer.js — are unaffected.
export const displayDate = (date) => {
  if (!date) return "";
  let len = date.length;
  return moment(date, [len === 4 ? "YYYY" : "YYYY-MM-DD"]).format(
    len === 4
      ? labelOr("history_date_format_year", "YYYY")
      : labelOr("history_date_format_full", "D MMM YYYY"),
  );
};
