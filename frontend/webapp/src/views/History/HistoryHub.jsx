/** @format */
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import BoMOnlineAPI, { assetUrl } from "src/models/BoMOnlineAPI";
import { label } from "../../models/Utils";
import { HISTORY_SECTIONS, pickRandom } from "./sections";
import { isEnabled } from "src/models/flags";
import { deriveSignal, formatSignal } from "./historySignal";
import { renderMoneyQuote } from "../_Common/moneyQuote";
import "./history-tokens.css";
import "./HistoryHub.css";

// Section key -> archive name to fetch a live list for (count + date range,
// and a content sampler). josephSmith's archive name differs from its key.
const ARCHIVE_BY_KEY = {
  josephSmith: "joseph-smith-statements",
  translation: "translation",
  reception: "reception",
  witnesses: "witnesses",
  lostPages: "lost-116-pages",
};

const thumbUrl = (id) => `${assetUrl}/history/thumbs/${String(id).padStart(4, "0")}`;

// Fetch each document archive once; expose { list } per section key.
function useArchiveLists() {
  const [lists, setLists] = useState({});
  useEffect(() => {
    let alive = true;
    Object.entries(ARCHIVE_BY_KEY).forEach(([key, archive]) => {
      BoMOnlineAPI({ history: { archive } }).then((r) => {
        if (alive) setLists((prev) => ({ ...prev, [key]: (r && r.history) || [] }));
      });
    });
    return () => { alive = false; };
  }, []);
  return lists;
}

function HeroImage({ src }) {
  return (
    <div className="historyHero">
      <img src={src} alt="" onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} />
    </div>
  );
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function HeroWitnesses({ three, eight }) {
  // Top third: the Three (triptych). Bottom two-thirds: the Eight (4×2 grid).
  // Shuffle within each group once per load so the arrangement varies.
  const t = useMemo(() => shuffle(three), [three]);
  const e = useMemo(() => shuffle(eight), [eight]);
  const cell = (src, i) => <div key={i} className="wCell" style={{ backgroundImage: `url("${src}")` }} />;
  return (
    <div className="historyHero historyHero--witnesses">
      <div className="wThree">{t.map(cell)}</div>
      <div className="wEight">{e.map(cell)}</div>
    </div>
  );
}

function HeroPlaceholder({ icon }) {
  return (
    <div className="historyHero historyHero--placeholder">
      <img src={icon} alt="" />
    </div>
  );
}

function Hero({ section, list }) {
  const { hero } = section;
  if (hero.type === "image") return <HeroImage src={hero.src} />;
  if (hero.type === "witnesses") return <HeroWitnesses three={hero.three} eight={hero.eight} />;
  if (hero.type === "placeholder") return <HeroPlaceholder icon={hero.icon} />;
  if (hero.type === "randomThumb") {
    const pick = pickRandom(list);
    return pick && pick.id != null
      ? <HeroImage src={thumbUrl(pick.id)} />
      : <HeroPlaceholder icon={section.icon} />;
  }
  return <HeroPlaceholder icon={section.icon} />;
}

// Plain text of a teaser (no truncation — the data layer already right-sizes it).
const plainText = (html) => String(html || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

// Pick a doc to preview: prefer one with a quote, else a teaser.
const pickPreview = (list) => {
  const quoted = (list || []).filter((d) => d && (d.money_quote || d.mini_quote));
  if (quoted.length) return pickRandom(quoted);
  return pickRandom((list || []).filter((d) => d && d.teaser));
};

// Bottom-half content sampler — a real money-quote (or teaser) from the archive,
// so each card previews what's inside (cf. Home/tiles ArchiveDocTile quote hero).
function Sampler({ list, pending }) {
  const doc = useMemo(() => pickPreview(list), [list]);
  // while the archive is still loading, hold the sampler's space (≈4 quote lines) so the
  // card doesn't jump when the quote lands; a loaded-but-empty list collapses it.
  if (!doc) return pending ? <div className="historyCard-sampler is-pending" aria-hidden="true" /> : null;
  const by = doc.quote_speaker || doc.source || doc.principal || null;
  const isQuote = !!(doc.money_quote || doc.mini_quote);
  return (
    <div className="historyCard-sampler">
      <blockquote className="historyCard-quote">
        <span className="historyCard-quoteText">
          {isQuote
            ? <>&ldquo;{renderMoneyQuote(doc.money_quote, doc.mini_quote)}&rdquo;</>
            : plainText(doc.teaser)}
        </span>
        {by ? <cite className="historyCard-quoteBy">— {by}</cite> : null}
      </blockquote>
    </div>
  );
}

// A non-clickable "coming soon" tile: hero + title + badge + blurb, no archive
// fetch, no signal or sampler. Distinct component so the live Card's hooks stay
// unconditional (react-hooks/rules-of-hooks).
function PlaceholderCard({ section }) {
  return (
    <div className="historyCard historyCard--placeholder">
      <Hero section={section} list={null} />
      <div className="historyCard-body">
        <div className="historyCard-name">{section.title}</div>
        <div className="historyCard-badge">Coming Soon</div>
        <div className="historyCard-blurb">{section.blurb}</div>
      </div>
    </div>
  );
}

function Card({ section, list }) {
  const signal = useMemo(() => {
    if (section.signal) return section.signal; // static (Witnesses)
    if (!list) return null; // still loading — omit line, never gape
    const { count, minYear, maxYear } = deriveSignal(list);
    return formatSignal(count, section.unit, minYear, maxYear);
  }, [section, list]);

  return (
    <Link className="historyCard" to={section.path}>
      <Hero section={section} list={list} />
      <div className="historyCard-body">
        <div className="historyCard-name">{section.title}</div>
        {signal ? <div className="historyCard-sig">{signal}</div> : null}
        <div className="historyCard-blurb">{section.blurb}</div>
        <Sampler list={list} pending={list === undefined && !!ARCHIVE_BY_KEY[section.key]} />
      </div>
    </Link>
  );
}

export default function HistoryHub() {
  useEffect(() => {
    document.title = label("menu_history") + " | " + label("home_title");
  }, []);
  const lists = useArchiveLists();
  const liveCount = HISTORY_SECTIONS.filter((s) => s.status === "live" && (!s.flag || isEnabled(s.flag))).length;
  return (
    <div className="container" style={{ display: "block" }}>
      <div id="page" className="hx">
        <div className="historyHub">
          <div className="historyHub-masthead">
            <div className="historyHub-kicker">The Book of Mormon in History</div>
            <h1 className="historyHub-title">Historical Sources</h1>
            <p className="historyHub-lede">
              {liveCount} collections tracing the record from its coming forth to its reception in the world.
            </p>
            <div className="historyHub-rule" />
          </div>
          <div className="historyHub-grid">
            {HISTORY_SECTIONS.filter((s) => !s.flag || isEnabled(s.flag)).map((s) =>
              s.status === "placeholder" ? (
                <PlaceholderCard key={s.key} section={s} />
              ) : (
                <Card key={s.key} section={s} list={lists[s.key]} />
              )
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
