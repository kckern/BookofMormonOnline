import { assetUrl } from "src/models/BoMOnlineAPI";
import "../history-tokens.css";

// The person rail shared by every person-lens page (a witness, Joseph Smith):
// portrait, optional name, a facts list and a short bio line. Class names are the
// existing `witness-*` ones so Witnesses.css and the dark-mode overrides apply.
// facts: [[label, value], …] — falsy values are skipped.
export default function SubjectRail({ slug, alt, name, facts = [], bio }) {
  return (
    <aside className="witness-rail">
      <div className="witness-hero">
        <div className="witness-hero-portrait">
          <img src={`${assetUrl}/history/witnesses/people/${slug}.jpg`} alt={alt || name || ""} />
        </div>
        <div className="witness-hero-bio">
          {name ? <h1 className="witness-hero-name">{name}</h1> : null}
          <dl className="witness-hero-facts">
            {facts
              .filter(([, v]) => v !== null && v !== undefined && v !== "" && !Number.isNaN(v))
              .map(([dt, dd]) => (
                <div className="witness-fact" key={dt}>
                  <dt>{dt}</dt>
                  <dd>{dd}</dd>
                </div>
              ))}
          </dl>
          <div className="witness-bio">{bio}</div>
        </div>
      </div>
    </aside>
  );
}
