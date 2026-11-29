
import { Link, useLocation } from "react-router-dom";
import { label } from "src/models/Utils";
import { isMessengerEnabled, SHOW_COMMUNITY_FEED } from "src/models/featureFlags";
import labelOr from "./tiles/_ds/labelOr";
import { discoverLabel } from "../_Common/discoverLabel";
import "./HomeTabs.css";

// The Sampler/explore tab has no dictionary key yet; fall back to "Explore"
// until `home_tab_explore` is added to the label dictionary (backend).
const exploreLabel = () => discoverLabel();

// Active tab from the pathname: /home/user → user, /home/community → community,
// anything else under /home → explore.
export const activeTabFor = (pathname) => {
  if (/^\/home\/user/.test(pathname)) return "user";
  if (/^\/home\/(community|feed)/.test(pathname)) return "community";
  return "explore";
};

export default function HomeTabs() {
  const { pathname } = useLocation();
  const active = activeTabFor(pathname);
  const useMessenger = isMessengerEnabled();

  const tabs = [
    { key: "explore", to: "/home", text: exploreLabel() },
    ...(useMessenger
      ? [{ key: "community", to: "/home/community", text: labelOr("menu_community", "Discussions") }]
      : SHOW_COMMUNITY_FEED
        ? [{ key: "community", to: "/home/feed", text: labelOr("menu_community", "Discussions") }]
        : []),
    { key: "user", to: "/home/user", text: label("user") },
  ];

  return (
    <nav className="home-tabs" aria-label="Home sections">
      {tabs.map((t) => (
        <Link
          key={t.key}
          to={t.to}
          aria-current={active === t.key ? "page" : undefined}
          className={"home-tab" + (active === t.key ? " active" : "")}
        >
          {t.text}
        </Link>
      ))}
      {active === "explore" && (
        <button
          type="button"
          className="home-tabs-reload"
          title={label("resample")}
          aria-label={label("resample")}
          onClick={() => window.dispatchEvent(new Event("home:resample"))}
        >
          ↻
        </button>
      )}
    </nav>
  );
}
