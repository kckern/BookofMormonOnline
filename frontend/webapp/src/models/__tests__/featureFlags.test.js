import { messengerAccess, isMessengerEnabled, isMessengerNavigationEnabled, isUnlistedMessengerPath } from "../featureFlags";

const setHost = (host) => {
  delete window.location;
  window.location = { host, pathname: "/" };
};

afterEach(() => {
  delete window.location;
  window.location = { host: "localhost", pathname: "/" };
});

test("production enables groups and keeps the unlisted feed standalone", () => {
  delete window.location;
  window.location = { host: "bookofmormon.online", pathname: "/home/feed" };
  expect(isUnlistedMessengerPath()).toBe(true);
  expect(isMessengerEnabled()).toBe(true);
  expect(isMessengerNavigationEnabled()).toBe(false);
  window.location.pathname = "/home/feedback";
  expect(isUnlistedMessengerPath()).toBe(false);
  expect(isMessengerNavigationEnabled()).toBe(true);
  expect(messengerAccess("bookofmormon.online", "/groups")).toEqual({ runtime: true, navigation: true });
});

describe("isMessengerEnabled host matching", () => {
  test.each([
    "localhost:8200",
    "127.0.0.1:8200",
    "10.0.0.10:8200",
    "192.168.1.50:8200",
    "172.16.0.2:8200",
    "172.31.255.254",
    "[::1]:8200",
  ])("on for local/private host %s", (host) => {
    setHost(host);
    expect(isMessengerEnabled()).toBe(true);
    expect(isMessengerNavigationEnabled()).toBe(true);
  });

  test.each([
    "bookofmormon.online",
    "bookofmormon.online:443",
    "staging.bookofmormon.online",
    "staging-ko.bookofmormon.online",
    "bom.kckern.net",
  ])("on for enabled host %s", (host) => {
    setHost(host);
    expect(isMessengerEnabled()).toBe(true);
  });

  test.each([
    "bookofmormon.online.example.org",
    "www.bookofmormon.online",
    "172.32.0.1", // outside the 172.16/12 private block
    "11.0.0.10", // public, despite resembling 10/8
  ])("off for public host %s", (host) => {
    setHost(host);
    expect(isMessengerEnabled()).toBe(false);
  });
});

test("recomputes availability after leaving the unlisted feed", () => {
  const host = "apex.study.test";
  expect(messengerAccess(host, "/home/feed")).toEqual({ runtime: true, navigation: false });
  expect(messengerAccess(host, "/lehites")).toEqual({ runtime: false, navigation: false });
  expect(messengerAccess(host, "/home/feedback").runtime).toBe(false);
  expect(messengerAccess("staging-ko.bookofmormon.online", "/home/feed/group")).toEqual({ runtime: true, navigation: false });
  expect(messengerAccess("staging-ko.bookofmormon.online", "/groups").navigation).toBe(true);
});

test("build override enables general routes and keeps feed navigation hidden", async () => {
  vi.stubEnv("REACT_APP_USE_MESSENGER", "true");
  vi.resetModules();
  try {
    const flags = await import("../featureFlags");
    expect(flags.messengerAccess("apex.study.test", "/groups").navigation).toBe(true);
    expect(flags.messengerAccess("apex.study.test", "/home/feed").navigation).toBe(false);
  } finally {
    vi.unstubAllEnvs();
    vi.resetModules();
  }
});
