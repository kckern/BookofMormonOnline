// Viewport / theme / UA matrix (spec 3.3). Ported from scripts/home-audit/tileharness.mjs so
// numbers match prior audits. Plain data, erasable TS only (node strips types for bin/*.mjs).

export type ProjectId =
  | "desktop-light" | "phone-light" | "phone-dark"
  | "desktop-dark" | "tablet-light" | "desktop-reduced-motion";

export interface UxProject {
  id: ProjectId;
  viewport: { width: number; height: number };
  isMobile: boolean;
  hasTouch: boolean;
  userAgent: string;
  theme: "light" | "dark";
  reducedMotion?: "reduce" | "no-preference";
  tags: ("pr" | "nightly")[];
}

// Real browser UAs: headless Chromium's default UA is classified as a bot by the Next front door.
export const UA_DESKTOP = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
export const UA_PHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
export const UA_TABLET = "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };

export const PROJECTS: UxProject[] = [
  { id: "desktop-light", viewport: DESKTOP, isMobile: false, hasTouch: false, userAgent: UA_DESKTOP, theme: "light", tags: ["pr", "nightly"] },
  { id: "phone-light", viewport: PHONE, isMobile: true, hasTouch: true, userAgent: UA_PHONE, theme: "light", tags: ["pr", "nightly"] },
  { id: "phone-dark", viewport: PHONE, isMobile: true, hasTouch: true, userAgent: UA_PHONE, theme: "dark", tags: ["pr", "nightly"] },
  { id: "desktop-dark", viewport: DESKTOP, isMobile: false, hasTouch: false, userAgent: UA_DESKTOP, theme: "dark", tags: ["nightly"] },
  { id: "tablet-light", viewport: { width: 820, height: 1180 }, isMobile: true, hasTouch: true, userAgent: UA_TABLET, theme: "light", tags: ["nightly"] },
  { id: "desktop-reduced-motion", viewport: DESKTOP, isMobile: false, hasTouch: false, userAgent: UA_DESKTOP, theme: "light", reducedMotion: "reduce", tags: ["nightly"] },
];

export const PROJECT_IDS = PROJECTS.map((p) => p.id);
