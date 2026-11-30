import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  SHELL_LABELS_EN,
  readStoredDictionary,
  seedDictionary,
  storageKey,
  storeDictionary,
} from "../labelSeed";
import { label } from "../Utils";

function memoryStorage(initial = {}) {
  const data = { ...initial };
  return {
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v); },
    data,
  };
}
const bigDict = (n = 60) =>
  Object.fromEntries(Array.from({ length: n }, (_, i) => [`k${i}`, `v${i}`]));

describe("labelSeed storage", () => {
  it("round-trips a full dictionary per language", () => {
    const s = memoryStorage();
    expect(storeDictionary("ko", bigDict(), s)).toBe(true);
    expect(readStoredDictionary("ko", s)).toEqual(bigDict());
    expect(readStoredDictionary("en", s)).toBeNull();
  });

  it("ignores junk: corrupt JSON, arrays, tiny objects", () => {
    expect(readStoredDictionary("en", memoryStorage({ [storageKey("en")]: "{nope" }))).toBeNull();
    expect(readStoredDictionary("en", memoryStorage({ [storageKey("en")]: "[1,2]" }))).toBeNull();
    expect(readStoredDictionary("en", memoryStorage({ [storageKey("en")]: '{"a":"b"}' }))).toBeNull();
  });

  it("survives storage that throws", () => {
    const throwing = {
      getItem: () => { throw new Error("SecurityError"); },
      setItem: () => { throw new Error("QuotaExceeded"); },
    };
    expect(readStoredDictionary("en", throwing)).toBeNull();
    expect(storeDictionary("en", bigDict(), throwing)).toBe(false);
    expect(readStoredDictionary("en", null)).toBeNull();
  });

  it("does not store a partial dictionary", () => {
    const s = memoryStorage();
    expect(storeDictionary("en", SHELL_LABELS_EN, s)).toBe(false);
    expect(s.data).toEqual({});
  });
});

describe("seedDictionary", () => {
  it("prefers the stored dictionary", () => {
    const target = {};
    const s = memoryStorage();
    storeDictionary("en", bigDict(), s);
    expect(seedDictionary("en", { target, storage: s })).toBe("stored");
    expect(target.dictionary).toEqual(bigDict());
    expect(target.dictionaryPartial).toBe(false);
  });

  it("falls back to the English shell baseline, marked partial", () => {
    const target = {};
    expect(seedDictionary("en", { target, storage: memoryStorage() })).toBe("baseline");
    expect(target.dictionary.menu_history).toBe("History");
    expect(target.dictionary.guest).toBe("Guest");
    expect(target.dictionaryPartial).toBe(true);
  });

  it("never seeds English into another language", () => {
    const target = {};
    expect(seedDictionary("ko", { target, storage: memoryStorage() })).toBe("none");
    expect(target.dictionary).toBeUndefined();
  });

  it("never replaces a loaded dictionary", () => {
    const target = { dictionary: { a: "b" } };
    expect(seedDictionary("en", { target, storage: memoryStorage() })).toBe("existing");
    expect(target.dictionary).toEqual({ a: "b" });
  });
});

describe("label() with a partial seed", () => {
  let saved;
  beforeEach(() => { saved = [global.dictionary, global.dictionaryPartial]; });
  afterEach(() => { [global.dictionary, global.dictionaryPartial] = saved; });

  it("answers missing keys with the pre-load placeholder, not the raw key", () => {
    global.dictionary = { guest: "Guest" };
    global.dictionaryPartial = true;
    expect(label("guest")).toBe("Guest");
    expect(label("some_page_key")).toBe(" ");
  });

  it("still echoes missing keys once the full dictionary is in", () => {
    global.dictionary = { guest: "Guest" };
    global.dictionaryPartial = false;
    expect(label("some_page_key")).toBe("some_page_key");
  });
});
