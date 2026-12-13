import { describe, expect, it } from "vitest";
import { virtualRange } from "./virtual-window";

describe("virtualRange", () => {
  it("returns an empty window for an empty list", () => {
    expect(virtualRange(0, 0, 400, 40, 2)).toEqual({ start: 0, end: 0, offset: 0, height: 0 });
  });

  it("windows by scroll position with overscan", () => {
    const r = virtualRange(1000, 400, 200, 40, 2);
    expect(r.height).toBe(40_000);
    expect(r.start).toBe(8); // 400/40 - 2
    expect(r.end).toBe(17); // ceil((400+200)/40) + 2
    expect(r.offset).toBe(320);
  });

  it("forces a selected index into the window", () => {
    const r = virtualRange(1000, 0, 200, 40, 0, 50);
    expect(r.start).toBe(0);
    expect(r.end).toBeGreaterThan(50);
  });
});
