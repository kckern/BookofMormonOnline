import { renderMoneyQuote } from "../../_Common/moneyQuote";
import "../history-tokens.css";

// The money-quote block, one attribution rule for every surface:
//   firsthand voice  → "quote" then "— Speaker" (right-aligned)
//   reported speaker → "Speaker: “quote”"
//   no speaker       → bare quote
// size "card" is the lead block of a source card; "detail" is the popup/drawer/
// entity-page quote. Class names are kept so existing styles and tests hold.
export default function Quote({ doc, size = "card" }) {
  if (!doc) return null;
  const text = doc.money_quote ? renderMoneyQuote(doc.money_quote, doc.mini_quote) : doc.mini_quote;
  if (!text) return null;
  const speaker = doc.quote_speaker;
  const firsthand = !!(speaker && doc.quote_is_witness_voice);
  const reported = !!(speaker && !doc.quote_is_witness_voice);

  if (size === "detail") {
    return (
      <blockquote className="historyPopupQuote">
        {reported ? <span className="historyPopupQuoteBy prefix">{speaker}:</span> : null}{" "}
        &ldquo;{text}&rdquo;
        {firsthand ? <cite className="historyPopupQuoteBy">&mdash; {speaker}</cite> : null}
      </blockquote>
    );
  }
  return (
    <blockquote className={"historyLead" + (firsthand ? " is-firsthand" : "")}>
      <span className="money_quote_text">
        {reported ? (
          <>
            <span className="money_quote_speaker-prefix">{speaker}:</span>{" "}
          </>
        ) : null}
        &ldquo;{text}&rdquo;
      </span>
      {firsthand ? (
        <footer className="money_quote_attribution">
          <span className="money_quote_speaker">&mdash; {speaker}</span>
        </footer>
      ) : null}
    </blockquote>
  );
}
