import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useCalmLoading } from "../useCalmLoading";

const opts = { delay: 300, minShow: 600 };

describe("useCalmLoading", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("shows content immediately when nothing is loading", () => {
    const { result } = renderHook(() => useCalmLoading(false, opts));
    expect(result.current).toBe("content");
  });

  it("never shows the loader for a load that ends inside the delay", () => {
    const { result, rerender } = renderHook(({ l }) => useCalmLoading(l, opts), { initialProps: { l: true } });
    expect(result.current).toBe("wait");
    act(() => { vi.advanceTimersByTime(200); });
    expect(result.current).toBe("wait");
    rerender({ l: false });
    expect(result.current).toBe("content");
    act(() => { vi.advanceTimersByTime(1000); });
    expect(result.current).toBe("content");
  });

  it("shows the loader after the delay and keeps it for the minimum time", () => {
    const { result, rerender } = renderHook(({ l }) => useCalmLoading(l, opts), { initialProps: { l: true } });
    act(() => { vi.advanceTimersByTime(300); });
    expect(result.current).toBe("loader");
    act(() => { vi.advanceTimersByTime(100); });
    rerender({ l: false });
    expect(result.current).toBe("loader"); // shown 100ms of 600
    act(() => { vi.advanceTimersByTime(499); });
    expect(result.current).toBe("loader");
    act(() => { vi.advanceTimersByTime(1); });
    expect(result.current).toBe("content");
  });

  it("goes straight to content when the loader already had its minimum", () => {
    const { result, rerender } = renderHook(({ l }) => useCalmLoading(l, opts), { initialProps: { l: true } });
    act(() => { vi.advanceTimersByTime(300 + 800); });
    expect(result.current).toBe("loader");
    rerender({ l: false });
    act(() => { vi.advanceTimersByTime(0); });
    expect(result.current).toBe("content");
  });

  it("hides content on the very render a new load starts", () => {
    const { result, rerender } = renderHook(({ l }) => useCalmLoading(l, opts), { initialProps: { l: false } });
    rerender({ l: true });
    expect(result.current).toBe("wait");
  });
});
